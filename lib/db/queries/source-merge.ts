import { UndoLog, blank, isUndoLog, q, replayUndoLog, rows, type Executor, type MergeOp as UndoOp, type Row } from './merge-undo';
import { ValidationError } from '@/lib/validation';
import { liveCitationSql } from './live-owner';

/**
 * Merging two sources (#489, ADR 0064): one source is kept, every citation, photo
 * and note on the other moves onto it, and the other source is removed. The undo
 * log (shared with the person merge, ADR 0052) lets revert put back exactly what
 * was there. A citation of the same fact on the same page as one the kept source
 * already has becomes one.
 */

const MERGE_TABLES = {
    Sources: ['Id'],
    Citation: ['Id'],
    MediaLink: ['MediaId', 'OwnerTable', 'OwnerId', 'OwnerFact'],
    NoteLink: ['NoteId', 'OwnerTable', 'OwnerId', 'OwnerFact'],
} as const satisfies Record<string, readonly string[]>;

type MergeTable = keyof typeof MERGE_TABLES;
type MergeOp = UndoOp<MergeTable>;

/** Rows of these tables carry a TreeId, which revert checks against the entry's tree. */
const TREE_TABLES: ReadonlySet<MergeTable> = new Set(['Sources', 'Citation']);

/** The fields the reader chooses between. A repository and its call number are one choice. */
export const SOURCE_MERGE_FIELDS = ['title', 'type', 'author', 'published', 'repository', 'abbreviation', 'text', 'contents'] as const;
export type SourceMergeField = (typeof SOURCE_MERGE_FIELDS)[number];
export type SourceMergeTake = Partial<Record<SourceMergeField, 'kept' | 'other'>>;

const FIELD_COLUMNS: Record<SourceMergeField, readonly string[]> = {
    title: ['Title'],
    type: ['Type'],
    author: ['Author'],
    published: ['PublicationInfo'],
    repository: ['RepositoryId', 'RepositoryName', 'CallNumber', 'RepositoryMedi'],
    abbreviation: ['Abbreviation'],
    text: ['Text'],
    contents: ['Contents'],
};

/** The columns that decide whether a field differs between the two sources. */
const COMPARED: Record<SourceMergeField, readonly string[]> = {
    title: ['Title'],
    type: ['Type'],
    author: ['Author'],
    published: ['PublicationInfo'],
    repository: ['RepositoryId', 'RepositoryName', 'CallNumber'],
    abbreviation: ['Abbreviation'],
    text: ['Text'],
    contents: ['Contents'],
};

const isBlank = (r: Row, f: SourceMergeField) => COMPARED[f].every((c) => blank(r[c]) === null);

/** The fields whose values differ between two sources rows. */
export function differingSourceFields(a: Row, b: Row): SourceMergeField[] {
    return SOURCE_MERGE_FIELDS.filter((f) => !COMPARED[f].every((c) => blank(a[c]) === blank(b[c])));
}

/**
 * The side each differing field comes from when the reader picks nothing: the
 * kept source's value, unless it is empty and the other has one.
 */
export function defaultSourceTake(kept: Row, other: Row): SourceMergeTake {
    const take: SourceMergeTake = {};
    for (const f of differingSourceFields(kept, other)) take[f] = isBlank(kept, f) && !isBlank(other, f) ? 'other' : 'kept';
    return take;
}

/** One side of the source merge dialog. */
export interface SourceMergeSide {
    Id: number;
    Title: string | null;
    Type: string | null;
    Author: string | null;
    PublicationInfo: string | null;
    RepositoryId: number | null;
    /** The repository's name: the linked repository's, else the typed one. */
    Repository: string | null;
    CallNumber: string | null;
    Abbreviation: string | null;
    Text: string | null;
    Contents: string | null;
    Counts: { citations: number; photos: number; notes: number };
}

export async function readSourceMergeSide(exec: Executor, treeId: number, sourceId: number): Promise<SourceMergeSide | null> {
    const found = await rows(exec,
        `SELECT s."Id", s."Title", s."Type", s."Author", s."PublicationInfo", s."RepositoryId",
                COALESCE(NULLIF(r."Name", ''), s."RepositoryName") AS "Repository",
                s."CallNumber", s."Abbreviation", s."Text", s."Contents",
                (SELECT COUNT(*)::int FROM "Citation" c WHERE c."SourceId" = s."Id" AND c."TreeId" = s."TreeId" AND ${liveCitationSql('c')}) AS citations,
                (SELECT COUNT(*)::int FROM "MediaLink" WHERE "OwnerTable" = 'Sources' AND "OwnerId" = s."Id") AS photos,
                (SELECT COUNT(*)::int FROM "NoteLink" WHERE "OwnerTable" = 'Sources' AND "OwnerId" = s."Id") AS notes
           FROM "Sources" s
           LEFT JOIN "Repository" r ON r."Id" = s."RepositoryId" AND r."TreeId" = s."TreeId"
          WHERE s."Id" = $1 AND s."TreeId" = $2`,
        [sourceId, treeId]);
    if (!found.length) return null;
    const r = found[0];
    const { citations, photos, notes, ...side } = r;
    return { ...(side as unknown as SourceMergeSide), Counts: { citations: citations as number, photos: photos as number, notes: notes as number } };
}

/** The citation columns that must agree (or be empty on the other) for two citations to become one. */
const CITATION_DETAIL = ['Note', 'Quay', 'DataText', 'DataDate', 'Even', 'Role', 'Url', 'Part', 'RawGedcom'] as const;

/** True when citation `other` adds nothing to `kept`: same fact, same page, nothing of its own. */
function sameCitation(kept: Row, other: Row): boolean {
    return kept.FactTable === other.FactTable && kept.FactId === other.FactId
        && blank(kept.Page) === blank(other.Page)
        && CITATION_DETAIL.every((c) => blank(other[c]) === null || blank(other[c]) === blank(kept[c]));
}

export interface SourceMergeSnapshot {
    keptId: number;
    mergedId: number;
    keptTitle: string;
    mergedTitle: string;
    /** The values not kept, per field, for the log. */
    notKept: Partial<Record<SourceMergeField, Row>>;
    moved: Record<'citations' | 'photos' | 'notes', number>;
    /** Citations, photos and notes the kept source already had: the other copy was dropped. */
    combined: Record<'citations' | 'photos' | 'notes', number>;
    ops: MergeOp[];
}

/**
 * Merge source `otherId` into `keptId`, in the caller's transaction. `take` picks,
 * per differing field, whose value the kept source ends with; a field left out
 * takes the default (the kept value, or the other's where the kept one is empty).
 */
export async function mergeSources(exec: Executor, treeId: number, keptId: number, otherId: number, take: SourceMergeTake): Promise<SourceMergeSnapshot> {
    const locked = await rows(exec, `SELECT * FROM "Sources" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2 ORDER BY "Id" FOR UPDATE`, [[keptId, otherId], treeId]);
    const kept = locked.find((r) => r.Id === keptId);
    const other = locked.find((r) => r.Id === otherId);
    if (!kept || !other) throw new Error('Source not found');

    const log = new UndoLog(exec, MERGE_TABLES);
    const moved = { citations: 0, photos: 0, notes: 0 };
    const combined = { citations: 0, photos: 0, notes: 0 };
    const differing = differingSourceFields(kept, other);
    const defaults = defaultSourceTake(kept, other);
    const taken = new Set(differing.filter((f) => (take[f] ?? defaults[f]) === 'other'));

    const set: Row = {};
    for (const f of taken) for (const c of FIELD_COLUMNS[f]) set[c] = other[c] ?? null;
    const notKept: Partial<Record<SourceMergeField, Row>> = {};
    for (const f of differing) {
        const from = taken.has(f) ? kept : other;
        if (isBlank(from, f)) continue;
        notKept[f] = Object.fromEntries(COMPARED[f].map((c) => [c, from[c] ?? null]));
    }

    // Citations: one of the same fact on the same page becomes one, unless the
    // other copy holds something of its own (a transcription, a link, a photo).
    const keptCitations = await rows(exec, `SELECT * FROM "Citation" WHERE "SourceId" = $1 AND "TreeId" = $2 ORDER BY "Id"`, [keptId, treeId]);
    for (const c of await rows(exec, `SELECT * FROM "Citation" WHERE "SourceId" = $1 AND "TreeId" = $2 ORDER BY "Id"`, [otherId, treeId])) {
        const twin = keptCitations.find((k) => sameCitation(k, c));
        const hasFiles = twin && (await rows(exec,
            `SELECT 1 FROM "MediaLink" WHERE "OwnerTable" = 'Citation' AND "OwnerId" = $1
             UNION ALL SELECT 1 FROM "NoteLink" WHERE "OwnerTable" = 'Citation' AND "OwnerId" = $1 LIMIT 1`, [c.Id])).length > 0;
        if (twin && !hasFiles) {
            await log.remove('Citation', c);
            combined.citations++;
        } else {
            await log.update('Citation', c, { SourceId: keptId });
            moved.citations++;
        }
    }
    // A citation of the other source in another tree would be lost to the cascade
    // when it goes, so refuse rather than lose it.
    const left = await rows(exec, `SELECT COUNT(*)::int AS n FROM "Citation" WHERE "SourceId" = $1`, [otherId]);
    if ((left[0].n as number) > 0) throw new Error('The other source is cited from outside this tree');

    // Photo and note links: one per (item, source, fact); one primary per source.
    for (const table of ['MediaLink', 'NoteLink'] as const) {
        const item = table === 'MediaLink' ? 'MediaId' : 'NoteId';
        const counter = table === 'MediaLink' ? 'photos' : 'notes';
        const keptPrimary = (await rows(exec, `SELECT 1 FROM ${q(table)} WHERE "OwnerTable" = 'Sources' AND "OwnerId" = $1 AND "IsPrimary" = 1`, [keptId])).length > 0;
        for (const link of await rows(exec, `SELECT * FROM ${q(table)} WHERE "OwnerTable" = 'Sources' AND "OwnerId" = $1 ORDER BY ${q(item)}`, [otherId])) {
            const dup = await rows(exec,
                `SELECT 1 FROM ${q(table)} WHERE "OwnerTable" = 'Sources' AND "OwnerId" = $1 AND ${q(item)} = $2 AND "OwnerFact" IS NOT DISTINCT FROM $3`,
                [keptId, link[item], link.OwnerFact ?? null]);
            if (dup.length) { await log.remove(table, link); combined[counter]++; continue; }
            await log.update(table, link, { OwnerId: keptId, ...(keptPrimary && link.IsPrimary === 1 ? { IsPrimary: 0 } : {}) });
            moved[counter]++;
        }
    }

    // The kept source takes the chosen values, then the other goes.
    await log.update('Sources', kept, set);
    await log.remove('Sources', other);

    const keptTitle = String((taken.has('title') ? other.Title : kept.Title) ?? '');
    return { keptId, mergedId: otherId, keptTitle, mergedTitle: String(other.Title ?? ''), notKept, moved, combined, ops: log.ops };
}

/** True when an audit entry's `merge` object has the shape revert needs. */
export function isSourceMergeSnapshot(v: unknown): v is SourceMergeSnapshot {
    const s = v as Partial<SourceMergeSnapshot> | null;
    return !!s && typeof s === 'object' && Number.isInteger(s.keptId) && Number.isInteger(s.mergedId) && isUndoLog(s.ops, MERGE_TABLES);
}

/** Play a source merge's undo log backwards. The merged source must still be gone and the kept one present. */
export async function revertSourceMerge(exec: Executor, treeId: number, snap: SourceMergeSnapshot): Promise<void> {
    const present = await rows(exec, `SELECT "Id" FROM "Sources" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2`, [[snap.keptId, snap.mergedId], treeId]);
    if (present.some((r) => r.Id === snap.mergedId)) throw new ValidationError('This merge was already reverted');
    if (!present.some((r) => r.Id === snap.keptId)) throw new ValidationError('The kept source no longer exists');
    await replayUndoLog(exec, treeId, snap.ops, MERGE_TABLES, TREE_TABLES);
}

/**
 * Audit entries after a merge that touched the kept source: the source itself, a
 * citation of it, or a photo or note link on it. Newest first, as revert plays them.
 */
export async function laterSourceMergeChanges(exec: Executor, treeId: number, mergeEntryId: number, keptId: number): Promise<Row[]> {
    const id = Math.trunc(keptId);
    const path = `$.** ? (@.SourceId == ${id} || (@.OwnerTable == "Sources" && @.OwnerId == ${id}) || (@.table == "Sources" && @.key.Id == ${id}))`;
    return rows(exec,
        `SELECT a.* FROM "AuditLog" a
          WHERE a."TreeId" = $1 AND a."Id" > $2
            AND a."EntityType" NOT IN ('import', 'datacheck', 'place')
            AND NOT COALESCE((a."Changes" -> 'snapshot') ? 'revertOf', false)
            AND NOT EXISTS (SELECT 1 FROM "AuditLog" t WHERE t."TreeId" = $1 AND t."Changes" -> 'snapshot' ->> 'revertOf' = a."Id"::text)
            AND (
              (a."EntityType" = 'source' AND a."EntityId" = $3)
              OR a."Changes" @? $4::jsonpath
              OR (a."EntityType" = 'citation' AND a."EntityId" IN (SELECT "Id" FROM "Citation" WHERE "SourceId" = $3 AND "TreeId" = $1))
              OR (a."EntityType" = 'note' AND a."EntityId" IN (SELECT "NoteId" FROM "NoteLink" WHERE "OwnerTable" = 'Sources' AND "OwnerId" = $3))
            )
          ORDER BY a."CreatedAt" DESC, a."Id" DESC`,
        [treeId, mergeEntryId, id, path]);
}

export const SOURCE_MERGE_SUMMARY = 'source_merge';
export const SOURCE_MERGE_REVERT_SUMMARY = 'source_merge_revert';

/** Write the merge's one audit entry: a `source` update on the kept record. */
export async function auditSourceMerge(exec: Executor, treeId: number, treeOwnerId: number, userId: number, snap: SourceMergeSnapshot): Promise<number> {
    const result = await exec.query(
        `INSERT INTO "AuditLog" ("TreeOwnerId", "UserId", "TreeId", "Action", "EntityType", "EntityId", "EntityLabel", "Changes")
         VALUES ($1, $2, $3, 'update', 'source', $4, $5, $6) RETURNING "Id"`,
        [treeOwnerId, userId, treeId, snap.keptId, snap.keptTitle || null, JSON.stringify({ summary: { kind: SOURCE_MERGE_SUMMARY }, merge: snap })],
    );
    return (result.rows[0] as { Id: number }).Id;
}
