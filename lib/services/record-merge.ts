import { getClient } from '@/lib/db/connection';
import { safeRollback } from '@/lib/db/rollback';
import { resolveTreeScope } from '@/lib/db/queries/trees';
import { withAuditIds, type Audited } from '@/lib/db/queries/audit-capture';
import {
  auditSourceMerge, defaultSourceTake, differingSourceFields, mergeSources, readSourceMergeSide, SOURCE_MERGE_FIELDS,
  type SourceMergeField, type SourceMergeSide, type SourceMergeTake,
} from '@/lib/db/queries/source-merge';
import {
  auditFamilyMerge, defaultFamilyTake, differingFamilyFields, findDuplicateFamilyFor, findFamilyEnding, findFamilyMergeBlock,
  findFamilyMergeCandidates, mergeFamilies, readFamilyMergeSide, FAMILY_MERGE_FIELDS,
  type FamilyChildTake, type FamilyEnding, type FamilyMergeBlock, type FamilyMergeCandidate, type FamilyMergeField,
  type FamilyMergeSide, type FamilyMergeTake,
} from '@/lib/db/queries/family-merge';
import { AccessError, NotFoundError } from '@/lib/data/errors';
import { ValidationError } from '@/lib/validation';

/**
 * Source and family merge (#489, ADR 0064): the same shape as the person merge
 * (ADR 0052). A merge rewrites many records at once, so it needs edit permission,
 * runs in one transaction and writes one revertible audit entry.
 */

interface ScopeParams {
  requestedTreeId?: number | null;
  requestedOwnerId: number | null;
  currentUserId: number;
}

async function mergeScope(params: ScopeParams, what: 'sources' | 'families') {
  const scope = await resolveTreeScope({ treeId: params.requestedTreeId, ownerId: params.requestedOwnerId }, params.currentUserId);
  if (scope.permission === 'view' || scope.permission === 'contribute') {
    throw new AccessError(`Merging ${what} needs edit permission for this tree`);
  }
  return scope;
}

function checkPair(aId: number, bId: number, what: string): void {
  if (!Number.isSafeInteger(aId) || aId <= 0 || !Number.isSafeInteger(bId) || bId <= 0) throw new ValidationError(`Two ${what} ids are required`);
  if (aId === bId) throw new ValidationError(`Pick two different ${what}s`);
}

function parseTake<F extends string>(value: unknown, fields: readonly F[]): Partial<Record<F, 'kept' | 'other'>> {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('take must be an object');
  const take: Partial<Record<F, 'kept' | 'other'>> = {};
  for (const [field, side] of Object.entries(value as Record<string, unknown>)) {
    if (!(fields as readonly string[]).includes(field)) throw new ValidationError(`Unknown field ${field}`);
    if (side !== 'kept' && side !== 'other') throw new ValidationError(`${field} must be "kept" or "other"`);
    take[field as F] = side;
  }
  return take;
}

async function inTransaction<T>(run: (client: Awaited<ReturnType<typeof getClient>>) => Promise<T>): Promise<T> {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const out = await run(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await safeRollback(client);
    throw err;
  } finally {
    client.release();
  }
}

async function withClient<T>(run: (client: Awaited<ReturnType<typeof getClient>>) => Promise<T>): Promise<T> {
  const client = await getClient();
  try {
    return await run(client);
  } finally {
    client.release();
  }
}

// ---- Sources ----

export interface SourceMergePreview {
  a: SourceMergeSide;
  b: SourceMergeSide;
  differing: SourceMergeField[];
  /** The side each differing field defaults to when `a` is kept. */
  defaults: SourceMergeTake;
}

export async function previewSourceMergeService(params: ScopeParams & { aId: number; bId: number }): Promise<SourceMergePreview> {
  checkPair(params.aId, params.bId, 'source');
  const scope = await mergeScope(params, 'sources');
  return withClient(async (client) => {
    const a = await readSourceMergeSide(client, scope.treeId, params.aId);
    const b = await readSourceMergeSide(client, scope.treeId, params.bId);
    if (!a || !b) throw new NotFoundError('Source not found');
    // Compare on the stored columns, as the merge does (the sides read the repository's name).
    const rows = (await client.query(`SELECT * FROM "Sources" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2`, [[params.aId, params.bId], scope.treeId])).rows as Record<string, unknown>[];
    const ra = rows.find((r) => r.Id === params.aId)!;
    const rb = rows.find((r) => r.Id === params.bId)!;
    return { a, b, differing: differingSourceFields(ra, rb), defaults: defaultSourceTake(ra, rb) };
  });
}

export async function mergeSourcesService(params: ScopeParams & { keptId: number; otherId: number; take?: unknown }): Promise<Audited<{ keptId: number }>> {
  checkPair(params.keptId, params.otherId, 'source');
  const take = parseTake(params.take, SOURCE_MERGE_FIELDS);
  const scope = await mergeScope(params, 'sources');
  return inTransaction(async (client) => {
    const found = await client.query(`SELECT COUNT(*)::int AS n FROM "Sources" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2`, [[params.keptId, params.otherId], scope.treeId]);
    if ((found.rows[0] as { n: number }).n !== 2) throw new NotFoundError('Source not found');
    const snapshot = await mergeSources(client, scope.treeId, params.keptId, params.otherId, take);
    const auditId = await auditSourceMerge(client, scope.treeId, scope.ownerId, params.currentUserId, snapshot);
    return withAuditIds({ keptId: params.keptId }, [auditId]);
  });
}

// ---- Families ----

export interface FamilyMergePreview {
  a: FamilyMergeSide;
  b: FamilyMergeSide;
  differing: FamilyMergeField[];
  defaults: FamilyMergeTake;
  blocked: FamilyMergeBlock | null;
  /** A divorce, annulment or separation on either family: maybe two marriages, not two copies. */
  ended: FamilyEnding | null;
}

export async function previewFamilyMergeService(params: ScopeParams & { aId: number; bId: number }): Promise<FamilyMergePreview> {
  checkPair(params.aId, params.bId, 'family');
  const scope = await mergeScope(params, 'families');
  return withClient(async (client) => {
    const a = await readFamilyMergeSide(client, scope.treeId, params.aId);
    const b = await readFamilyMergeSide(client, scope.treeId, params.bId);
    if (!a || !b) throw new NotFoundError('Family not found');
    const rows = (await client.query(`SELECT * FROM "Families" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2`, [[params.aId, params.bId], scope.treeId])).rows as Record<string, unknown>[];
    const ra = rows.find((r) => r.Id === params.aId)!;
    const rb = rows.find((r) => r.Id === params.bId)!;
    return {
      a, b,
      differing: differingFamilyFields(ra, rb),
      defaults: defaultFamilyTake(ra, rb),
      blocked: await findFamilyMergeBlock(client, scope.treeId, params.aId, params.bId),
      ended: await findFamilyEnding(client, scope.treeId, [params.aId, params.bId]),
    };
  });
}

/** The families that could merge with one family, for the picker and the family page's prompt. */
export async function familyMergeCandidatesService(params: ScopeParams & { familyId: number }): Promise<FamilyMergeCandidate[]> {
  const scope = await mergeScope(params, 'families');
  return withClient((client) => findFamilyMergeCandidates(client, scope.treeId, params.familyId));
}

/** After a person merge: two families of that person with the same partner, if any. */
export async function duplicateFamilyForPersonService(params: ScopeParams & { personId: number }): Promise<{ keptId: number; otherId: number; partnerId: number } | null> {
  const scope = await mergeScope(params, 'families');
  return withClient((client) => findDuplicateFamilyFor(client, scope.treeId, params.personId));
}

function parseChildTake(value: unknown): FamilyChildTake {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('children must be an object');
  const out: FamilyChildTake = {};
  for (const [id, side] of Object.entries(value as Record<string, unknown>)) {
    const n = Number(id);
    if (!Number.isSafeInteger(n) || n <= 0) throw new ValidationError('children must be keyed by person id');
    if (side !== 'kept' && side !== 'other') throw new ValidationError('A child must be "kept" or "other"');
    out[n] = side;
  }
  return out;
}

const personName = (p: { FirstName: string | null; LastName: string | null }) => [p.FirstName, p.LastName].filter((v) => v && v.trim()).join(' ');

export async function mergeFamiliesService(params: ScopeParams & { keptId: number; otherId: number; take?: unknown; children?: unknown }): Promise<Audited<{ keptId: number }>> {
  checkPair(params.keptId, params.otherId, 'family');
  const take = parseTake(params.take, FAMILY_MERGE_FIELDS);
  const children = parseChildTake(params.children);
  const scope = await mergeScope(params, 'families');
  return inTransaction(async (client) => {
    const kept = await readFamilyMergeSide(client, scope.treeId, params.keptId);
    const other = await readFamilyMergeSide(client, scope.treeId, params.otherId);
    if (!kept || !other) throw new NotFoundError('Family not found');
    if (await findFamilyMergeBlock(client, scope.treeId, params.keptId, params.otherId)) {
      throw new ValidationError('These two families don\'t share their partners, or a child of one is a partner, so they can\'t be merged');
    }
    const names = [...kept.partners, ...other.partners.filter((p) => !kept.partners.some((k) => k.Id === p.Id))].map(personName).filter(Boolean);
    const snapshot = await mergeFamilies(client, scope.treeId, params.keptId, params.otherId, take, children, names.join(' & '));
    const auditId = await auditFamilyMerge(client, scope.treeId, scope.ownerId, params.currentUserId, snapshot);
    return withAuditIds({ keptId: params.keptId }, [auditId]);
  });
}
