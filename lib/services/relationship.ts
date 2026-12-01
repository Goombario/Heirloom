import { query } from '@/lib/db/connection';
import { resolveTreeScope } from '@/lib/db/queries/trees';
import { effectiveFirstName, primaryNickname } from '@/lib/db/queries/people';
import type { RelationshipResult } from '@/lib/data/types';
import { displayFullName } from '@/lib/utils/names';
import { getFamilyEndDates } from '@/lib/db/queries/families';
import { countsAsStepChild, type GuardMarriage } from '@/lib/tree/stepChildGuard';

/** Minimal person row for relationship-path name labels. */
interface PersonNameRow {
  Id: number;
  FirstName: string | null;
  LastName: string | null;
  EffectiveFirstName: string | null;
  Nickname: string | null;
  BirthDate: string | null;
}

interface FamilyRow {
  Id: number;
  Partner1Id: number | null;
  Partner2Id: number | null;
  HusbandId: number | null;
  WifeId: number | null;
  MarriageDate: string | null;
}

interface FamilyPersonRow {
  FamiliesAsChildId: number;
  ChildrenId: number;
  Partner1Relationship: string | null;
  Partner2Relationship: string | null;
}

export interface GetRelationshipParams {
  person1Id: number;
  person2Id: number;
  requestedTreeId: number | null;
  requestedOwnerId: number | null;
  currentUserId: number;
}

type Step = 'spouse' | 'parent' | 'child';
interface Parents { blood: Map<number, Set<number>>; step: Map<number, Set<number>> }
/** One edge of the family graph: `rel` is how the neighbour relates to this person
 *  ("child" = this person is the neighbour's child). `step` marks a stepchild link
 *  (#982, FTM's `_FREL` / `_MREL` Step). */
interface Edge { to: number; rel: Step; step: boolean; family?: number }

/**
 * GET /api/relationship logic. A blood relation is named before any path through
 * a marriage: two cousins whose parents also married into each other's family are
 * cousins, not step-siblings, even when the marriage path is shorter. Order:
 * spouses, then the shortest blood path, then the shortest path of any kind.
 */
export async function getRelationshipService(
  params: GetRelationshipParams
): Promise<RelationshipResult> {
  const { person1Id, person2Id, requestedTreeId, requestedOwnerId, currentUserId } = params;

  const scope = await resolveTreeScope(
    { treeId: requestedTreeId, ownerId: requestedOwnerId },
    currentUserId
  );
  const treeId = scope.treeId;

  const [peopleRes, familiesRes, fpRes, endDates] = await Promise.all([
    query(
      `SELECT p."Id", p."FirstName", p."LastName", p."BirthDate",
              ${effectiveFirstName('p')} AS "EffectiveFirstName",
              ${primaryNickname('p')} AS "Nickname"
       FROM "People" p WHERE p."TreeId" = $1`,
      [treeId]
    ),
    query('SELECT "Id", "Partner1Id", "Partner2Id", "HusbandId", "WifeId", "MarriageDate" FROM "Families" WHERE "TreeId" = $1', [treeId]),
    query(
      `SELECT fp."FamiliesAsChildId", fp."ChildrenId", fp."Partner1Relationship", fp."Partner2Relationship" FROM "FamilyPerson" fp
       INNER JOIN "Families" f ON fp."FamiliesAsChildId" = f."Id"
       WHERE f."TreeId" = $1`,
      [treeId]
    ),
    getFamilyEndDates(treeId),
  ]);

  const people = peopleRes.rows as PersonNameRow[];
  const peopleMap = new Map(people.map((p) => [p.Id, p]));
  const families = familiesRes.rows as FamilyRow[];
  const familyById = new Map(families.map((f) => [f.Id, f]));
  const familyPersons = fpRes.rows as FamilyPersonRow[];

  const graph = new Map<number, Edge[]>();
  const link = (a: number, b: number, rel: Step, step: boolean, family?: number) => {
    let edges = graph.get(a);
    if (!edges) graph.set(a, edges = []);
    if (!edges.some((e) => e.to === b && e.rel === rel)) edges.push({ to: b, rel, step, ...(family !== undefined ? { family } : {}) });
  };
  /** Each person's marriages, for the stepchild timing guard (#366). */
  const guardOf = (f: FamilyRow): GuardMarriage => ({ id: f.Id, marriageDate: f.MarriageDate, endDate: endDates.get(f.Id) });
  const marriagesOf = new Map<number, GuardMarriage[]>();
  /** Each person's blood and step parents, for telling half-siblings apart. */
  const parents: Parents = { blood: new Map(), step: new Map() };

  for (const family of families) {
    const fp1 = family.Partner1Id ?? family.HusbandId ?? null;
    const fp2 = family.Partner2Id ?? family.WifeId ?? null;
    if (fp1 && fp2) {
      link(fp1, fp2, 'spouse', false, family.Id);
      link(fp2, fp1, 'spouse', false, family.Id);
    }
    for (const id of new Set([fp1, fp2])) {
      if (!id) continue;
      let list = marriagesOf.get(id);
      if (!list) marriagesOf.set(id, list = []);
      list.push(guardOf(family));
    }
  }

  for (const fp of familyPersons) {
    const family = familyById.get(fp.FamiliesAsChildId);
    if (!family) continue;
    const childId = fp.ChildrenId;
    const slots: [number | null, string | null][] = [
      [family.Partner1Id ?? family.HusbandId ?? null, fp.Partner1Relationship],
      [family.Partner2Id ?? family.WifeId ?? null, fp.Partner2Relationship],
    ];
    for (const [parentId, rel] of slots) {
      if (!parentId) continue;
      const step = rel === 'Step';
      link(parentId, childId, 'parent', step);
      link(childId, parentId, 'child', step);
      const byChild = step ? parents.step : parents.blood;
      let set = byChild.get(childId);
      if (!set) byChild.set(childId, set = new Set());
      set.add(parentId);
    }
  }

  /** Whether `childId`, `spouseId`'s child, fails the timing guard for the marriage on `edge` (#366). */
  const childOfFormer = (edge: Edge, spouseId: number, childId: number): boolean => {
    const family = edge.family !== undefined ? familyById.get(edge.family) : undefined;
    if (!family) return false;
    return !countsAsStepChild(peopleMap.get(childId)?.BirthDate, guardOf(family), marriagesOf.get(spouseId) ?? []);
  };

  const toResult = (ids: number[], edges: Edge[]): RelationshipResult => {
    const path = ids.map((id, idx) => {
      const person = peopleMap.get(id);
      const name = person ? displayFullName(person) : 'Unknown';
      return { id, name, relationship: idx === 0 ? 'Start' : edges[idx - 1].rel };
    });
    return { path, relationship: formerSpouseLabel(edges, ids, childOfFormer) ?? describeRelationship(edges, parents, ids), degree: path.length - 1 };
  };

  const spouse = (graph.get(person1Id) ?? []).find((e) => e.to === person2Id && e.rel === 'spouse');
  if (spouse) return toResult([person1Id, person2Id], [spouse]);

  const blood = bloodPath(graph, person1Id, person2Id);
  if (blood) return toResult(blood.ids, blood.edges);
  const any = shortestPath(graph, person1Id, person2Id);
  if (any) return toResult(any.ids, any.edges);

  return { path: [], relationship: 'No relationship found', degree: -1 };
}

function unwind(prev: Map<number | string, { key: number | string; id: number; edge: Edge }>, from: number | string, to: number | string, toId: number) {
  const ids = [toId];
  const edges: Edge[] = [];
  for (let cur = to; cur !== from;) {
    const p = prev.get(cur)!;
    edges.unshift(p.edge);
    ids.unshift(p.id);
    cur = p.key;
  }
  return { ids, edges };
}

/**
 * The shortest blood path: up through parents, then down through children, never
 * across a marriage or a stepchild link, and never down then up again (that goes
 * through a co-parent, who is no blood relation).
 */
function bloodPath(graph: Map<number, Edge[]>, from: number, to: number): { ids: number[]; edges: Edge[] } | null {
  const start = `${from}:up`;
  const prev = new Map<number | string, { key: number | string; id: number; edge: Edge }>();
  const seen = new Set<string>([start]);
  const queue: [number, 'up' | 'down'][] = [[from, 'up']];
  while (queue.length > 0) {
    const [id, phase] = queue.shift()!;
    const key = `${id}:${phase}`;
    if (id === to) return unwind(prev, start, key, to);
    for (const e of graph.get(id) ?? []) {
      if (e.rel === 'spouse' || e.step || (phase === 'down' && e.rel === 'child')) continue;
      const next: 'up' | 'down' = e.rel === 'child' ? 'up' : 'down';
      const nextKey = `${e.to}:${next}`;
      if (seen.has(nextKey)) continue;
      seen.add(nextKey);
      prev.set(nextKey, { key, id, edge: e });
      queue.push([e.to, next]);
    }
  }
  return null;
}

/** The shortest path of any kind; among equally short ones, the fewest marriages. */
function shortestPath(graph: Map<number, Edge[]>, from: number, to: number): { ids: number[]; edges: Edge[] } | null {
  const prev = new Map<number | string, { key: number | string; id: number; edge: Edge }>();
  const depth = new Map<number, number>([[from, 0]]);
  const marriages = new Map<number, number>([[from, 0]]);
  const queue = [from];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (id === to) return unwind(prev, from, to, to);
    const d = depth.get(id)!;
    for (const e of graph.get(id) ?? []) {
      const m = marriages.get(id)! + (e.rel === 'spouse' ? 1 : 0);
      if (!depth.has(e.to)) {
        depth.set(e.to, d + 1);
        queue.push(e.to);
      } else if (depth.get(e.to) !== d + 1 || m >= marriages.get(e.to)!) {
        continue;
      }
      marriages.set(e.to, m);
      prev.set(e.to, { key: id, id, edge: e });
    }
  }
  return null;
}

/**
 * A spouse's descendant (or ancestor) reached through a marriage at one end of the
 * path, where the child next to that spouse fails the stepchild timing guard
 * (#366, ADR 0058): born after the marriage was over, so not a step-relation.
 * Returns null when the guard doesn't apply. A recorded Step link never reaches
 * here: it is a direct edge, which the path search prefers.
 */
function formerSpouseLabel(edges: Edge[], ids: number[], childOfFormer: (edge: Edge, spouseId: number, childId: number) => boolean): string | null {
  if (edges.length < 2) return null;
  const first = edges[0];
  const last = edges[edges.length - 1];
  if (first.rel === 'spouse' && last.rel !== 'spouse') {
    const core = edges.slice(1);
    if (core.every((e) => e.rel === 'parent' && !e.step) && childOfFormer(first, ids[1], ids[2])) {
      return `${getKinshipTerm(0, core.length)} of a former spouse`;
    }
  }
  if (last.rel === 'spouse' && first.rel !== 'spouse') {
    const core = edges.slice(0, -1);
    const n = ids.length;
    if (core.every((e) => e.rel === 'child' && !e.step) && childOfFormer(last, ids[n - 2], ids[n - 3])) {
      return `${getKinshipTerm(core.length, 0)}’s former spouse`;
    }
  }
  return null;
}

function describeRelationship(edges: Edge[], parents: Parents, ids: number[]): string {
  if (edges.length === 0) return 'Same person';
  const hasSpousePrefix = edges[0].rel === 'spouse';
  const hasSpouseSuffix = edges[edges.length - 1].rel === 'spouse';
  const core = edges.filter((e) => e.rel !== 'spouse');
  if (core.length === 0) return edges.length === 1 ? 'Spouse' : `${edges.length}-step relationship`;

  let up = 0;
  let down = 0;
  let switchedToDown = false;
  for (const e of core) {
    if (e.rel === 'child') {
      if (switchedToDown) {
        return formatWithInLaw(`${edges.length}-step relationship`, hasSpousePrefix, hasSpouseSuffix, 1, 1);
      }
      up++;
    } else {
      switchedToDown = true;
      down++;
    }
  }
  const kin = getKinshipTerm(up, down);

  // A marriage inside the path (up to a parent, across to their partner, down to
  // that partner's child) or a stepchild link: a step-relation, never blood.
  const inner = edges.slice(1, -1).some((e) => e.rel === 'spouse');
  if (inner || core.some((e) => e.step)) {
    if (hasSpousePrefix || hasSpouseSuffix) return `${kin} (by marriage)`;
    if (up === 0 || down === 0 || (up === 1 && down === 1)) return `Step-${kin.toLowerCase()}`;
    return `${kin} (by marriage)`;
  }

  if (up === 1 && down === 1 && !hasSpousePrefix && !hasSpouseSuffix && isHalfSibling(parents, ids[0], ids[ids.length - 1])) {
    return 'Half-sibling';
  }
  return formatWithInLaw(kin, hasSpousePrefix, hasSpouseSuffix, up, down);
}

/**
 * Siblings who share exactly one parent, where the record shows the other parent
 * differs: each has a second, different parent, or one's other parent is recorded
 * as the other's step-parent. A missing parent alone proves nothing.
 */
function isHalfSibling(parents: Parents, a: number, b: number): boolean {
  const pa = parents.blood.get(a) ?? new Set<number>();
  const pb = parents.blood.get(b) ?? new Set<number>();
  const shared = [...pa].filter((p) => pb.has(p));
  if (shared.length !== 1) return false;
  const otherA = [...pa].filter((p) => p !== shared[0]);
  const otherB = [...pb].filter((p) => p !== shared[0]);
  if (otherA.length > 0 && otherB.length > 0) return true;
  const stepA = parents.step.get(a) ?? new Set<number>();
  const stepB = parents.step.get(b) ?? new Set<number>();
  return otherA.some((p) => stepB.has(p)) || otherB.some((p) => stepA.has(p));
}

/**
 * A blood relation reached through one marriage at an end of the path. Your
 * spouse's descendant is your step-relation (spouse's child = stepchild) and
 * their other kin are in-laws (spouse's parent = parent-in-law). Your ancestor's
 * spouse is your step-relation (parent's spouse = step-parent) and your other
 * kin's spouses are in-laws (child's spouse = child-in-law). `label` names the
 * end person relative to the start.
 */
function formatWithInLaw(label: string, prefix: boolean, suffix: boolean, up = 0, down = 0): string {
  if (!prefix && !suffix) return label;
  if (prefix && !suffix) return up === 0 ? `Step-${label.toLowerCase()}` : `${label}-in-law`;
  if (suffix && !prefix) return down === 0 ? `Step-${label.toLowerCase()}` : `${label}-in-law`;
  return `${label} (by marriage)`;
}

function getKinshipTerm(up: number, down: number): string {
  if (down === 0) {
    if (up === 1) return 'Parent';
    if (up === 2) return 'Grandparent';
    if (up === 3) return 'Great-grandparent';
    return 'Great-'.repeat(up - 2) + 'grandparent';
  }
  if (up === 0) {
    if (down === 1) return 'Child';
    if (down === 2) return 'Grandchild';
    if (down === 3) return 'Great-grandchild';
    return 'Great-'.repeat(down - 2) + 'grandchild';
  }
  if (up === 1 && down === 1) return 'Sibling';
  if (up === 1 && down === 2) return 'Niece/Nephew';
  if (up === 2 && down === 1) return 'Uncle/Aunt';
  if (up === 1 && down === 3) return 'Grand-niece/nephew';
  if (up === 3 && down === 1) return 'Grand-uncle/aunt';
  if (up === 1 && down > 3) return 'Great-'.repeat(down - 2) + 'grand-niece/nephew';
  if (up > 3 && down === 1) return 'Great-'.repeat(up - 2) + 'grand-uncle/aunt';

  const cousinDegree = Math.min(up, down) - 1;
  const removed = Math.abs(up - down);
  if (cousinDegree <= 0) {
    if (up > down) return 'Great-'.repeat(Math.max(0, up - 2)) + (up >= 2 ? 'grand-' : '') + 'uncle/aunt';
    return 'Great-'.repeat(Math.max(0, down - 2)) + (down >= 2 ? 'grand-' : '') + 'niece/nephew';
  }
  const ordinal = getOrdinal(cousinDegree);
  if (removed === 0) return `${ordinal} cousin`;
  return `${ordinal} cousin ${removed}x removed`;
}

function getOrdinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}
