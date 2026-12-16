'use client';

import { useEffect, useState } from 'react';
import { getDataClient } from '@/lib/data';
import type { DataClient, FamilyDetail, NameVariant, Note, PedigreeMarriage } from '@/lib/data/types';
import type { PersonWithRelations } from '@/lib/db/schema';
import type { PersonWithParentFamily } from '@/lib/db/queries/people';
import type { FamilyWithSpouseNames } from '@/lib/db/queries/families';
import type { TreeNode } from '@/app/components/tree/types';
import { LINK_OWNER_TABLES } from '@/lib/db/fact-tables';
import { marriageKey } from '@/app/tree/usePedigreeFacts';
import type { CitationMap } from './reportKit';

/** What each report is drawn from (#482). Every read goes through the data client,
 *  so the hosted build applies the tree's view permission and the local builds read
 *  their own database: the same reads the person, family and tree pages make. */
export type ReportKind = 'family' | 'person' | 'ancestors' | 'descendants' | 'birthdays' | 'surnames';

export const LIST_KINDS = ['birthdays', 'surnames'] as const;

export interface FamilyReportData {
  detail: FamilyDetail;
  /** Partner 1 and partner 2 with their events, parents and other partners. */
  partners: [PersonWithRelations | null, PersonWithRelations | null];
  /** Each child's own record, for whom they married. */
  children: Map<number, PersonWithRelations>;
  familyCitations: CitationMap;
  partnerCitations: [CitationMap, CitationMap];
  notes: Note[];
  /** Person id to their portrait's media id, when photos are on. */
  photos: Map<number, number>;
}

export interface PersonReportData {
  person: PersonWithRelations;
  variants: NameVariant[];
  citations: CitationMap;
  /** By family id: the marriage's own citations. */
  familyCitations: Map<number, CitationMap>;
  notes: Note[];
  photos: Map<number, number>;
}

export interface LineReportData {
  root: TreeNode;
  /** Everyone in the tree, for their names and vitals. */
  people: Map<number, PersonWithParentFamily>;
  /** By the couple's ids, lower first. */
  marriages: Map<string, PedigreeMarriage>;
  /** Per person, when sources are on. */
  citations: Map<number, CitationMap>;
  /** Per person, when notes are on. */
  notes: Map<number, Note[]>;
}

export interface ListReportData {
  people: PersonWithParentFamily[];
  families: FamilyWithSpouseNames[];
}

type ReportData =
  | { kind: 'family'; data: FamilyReportData }
  | { kind: 'person'; data: PersonReportData }
  | { kind: 'ancestors' | 'descendants'; data: LineReportData }
  | { kind: 'birthdays' | 'surnames'; data: ListReportData };

export interface ReportRequest {
  kind: ReportKind;
  id: number | null;
  treeId: number | null;
  sources: boolean;
  notes: boolean;
  photos: boolean;
}

const none = async <T,>(value: T) => value;

/** Run `fn` over `items` a few at a time: a long line of ancestors shouldn't open a hundred requests at once. */
async function eachLimited<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (at < items.length) {
      const i = at++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

/** Everyone's portrait, from the people list, when the report shows photos. */
async function portraits(c: DataClient, r: ReportRequest): Promise<Map<number, number>> {
  if (!r.photos) return new Map();
  const { people } = await c.people.list({ treeId: r.treeId });
  return new Map(people.filter((p) => p.PrimaryMediaId).map((p) => [p.Id, p.PrimaryMediaId!]));
}

async function loadFamily(c: DataClient, id: number, r: ReportRequest): Promise<FamilyReportData> {
  const detail = await c.families.get(id, r.treeId);
  const ids = [detail.family.Partner1Id, detail.family.Partner2Id] as const;
  const childIds = (detail.children ?? []).map((ch) => ch.Id);
  const [partners, kids, familyCitations, partnerCitations, notes, photos] = await Promise.all([
    Promise.all(ids.map((pid) => (pid ? c.people.get(pid, r.treeId) : none(null)))),
    eachLimited(childIds, 6, (cid) => c.people.get(cid, r.treeId).catch(() => null)),
    r.sources ? c.citations.listForFamily(id, r.treeId) : none({}),
    Promise.all(ids.map((pid) => (pid && r.sources ? c.citations.listForPerson(pid, r.treeId) : none({})))),
    r.notes ? c.notes.listForOwner(LINK_OWNER_TABLES.FAMILIES, id, r.treeId) : none([]),
    portraits(c, r),
  ]);
  const children = new Map<number, PersonWithRelations>();
  kids.forEach((k) => { if (k) children.set(k.Id, k); });
  return {
    detail,
    partners: [partners[0], partners[1]],
    children,
    familyCitations,
    partnerCitations: [partnerCitations[0], partnerCitations[1]],
    notes,
    photos,
  };
}

async function loadPerson(c: DataClient, id: number, r: ReportRequest): Promise<PersonReportData> {
  const [person, variants, citations, notes, photos] = await Promise.all([
    c.people.get(id, r.treeId),
    c.people.listNameVariants(id, r.treeId),
    r.sources ? c.citations.listForPerson(id, r.treeId) : none({}),
    r.notes ? c.notes.listForOwner(LINK_OWNER_TABLES.PEOPLE, id, r.treeId) : none([]),
    portraits(c, r),
  ]);
  const familyIds = (person.spouses ?? []).map((s) => s.family.Id);
  const famCites = r.sources ? await eachLimited(familyIds, 4, (fid) => c.citations.listForFamily(fid, r.treeId).catch(() => ({}))) : [];
  return { person, variants, citations, notes, photos, familyCitations: new Map(familyIds.map((fid, i) => [fid, famCites[i] ?? {}])) };
}

/** Everyone a line report prints, up to its generations. */
function lineIds(root: TreeNode): number[] {
  const ids = new Set<number>();
  const walk = (n: TreeNode) => {
    if (ids.has(n.id) && n.repeat) return;
    ids.add(n.id);
    for (const s of n.spouses) ids.add(s.id);
    for (const ch of n.children ?? []) walk(ch);
  };
  walk(root);
  return [...ids];
}

async function loadLine(c: DataClient, id: number, mode: 'ancestors' | 'descendants', r: ReportRequest): Promise<LineReportData> {
  const [tree, list, facts] = await Promise.all([
    c.tree.get({ id, mode, treeId: r.treeId }),
    c.people.list({ treeId: r.treeId }),
    c.tree.getPedigreeFacts(r.treeId),
  ]);
  const marriages = new Map<string, PedigreeMarriage>();
  for (const m of facts.marriages) if (!marriages.has(marriageKey(...m.partners))) marriages.set(marriageKey(...m.partners), m);
  const ids = r.sources || r.notes ? lineIds(tree.tree) : [];
  const [cites, notes] = await Promise.all([
    r.sources ? eachLimited(ids, 6, (pid) => c.citations.listForPerson(pid, r.treeId).catch(() => ({}))) : none([]),
    r.notes ? eachLimited(ids, 6, (pid) => c.notes.listForOwner(LINK_OWNER_TABLES.PEOPLE, pid, r.treeId).catch(() => [])) : none([]),
  ]);
  return {
    root: tree.tree,
    people: new Map(list.people.map((p) => [p.Id, p])),
    marriages,
    citations: new Map(r.sources ? ids.map((pid, i) => [pid, (cites as CitationMap[])[i]]) : []),
    notes: new Map(r.notes ? ids.map((pid, i) => [pid, (notes as Note[][])[i]]) : []),
  };
}

async function load(r: ReportRequest): Promise<ReportData> {
  const c = await getDataClient();
  switch (r.kind) {
    case 'family': return { kind: 'family', data: await loadFamily(c, r.id!, r) };
    case 'person': return { kind: 'person', data: await loadPerson(c, r.id!, r) };
    case 'ancestors':
    case 'descendants': return { kind: r.kind, data: await loadLine(c, r.id!, r.kind, r) };
    case 'birthdays':
    case 'surnames': {
      const [people, families] = await Promise.all([c.people.list({ treeId: r.treeId }), r.kind === 'birthdays' ? c.families.list(r.treeId) : none({ families: [], count: 0 })]);
      return { kind: r.kind, data: { people: people.people, families: families.families } };
    }
  }
}

export type ReportState = { phase: 'loading' } | { phase: 'error' } | { phase: 'ready'; report: ReportData };

/** Load the report asked for, again whenever the request changes. */
export function useReportData(r: ReportRequest | null): ReportState {
  const key = r ? JSON.stringify(r) : null;
  const [state, setState] = useState<{ key: string | null; state: ReportState }>({ key: null, state: { phase: 'loading' } });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const req = JSON.parse(key) as ReportRequest;
    load(req).then(
      (report) => { if (live) setState({ key, state: { phase: 'ready', report } }); },
      (err: unknown) => {
        console.error('Failed to load the report:', err);
        if (live) setState({ key, state: { phase: 'error' } });
      },
    );
    return () => { live = false; };
  }, [key]);
  return state.key === key ? state.state : { phase: 'loading' };
}
