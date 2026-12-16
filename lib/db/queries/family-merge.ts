import { UndoLog, blank, isUndoLog, q, replayUndoLog, rows, type Executor, type MergeOp as UndoOp, type Row } from './merge-undo';
import { ValidationError } from '@/lib/validation';
import { factPlaceColumnFor, factPlaceTextSql } from './place-links';
import { relationshipLine } from './families';
import { effectiveFirstName } from './people';
import { FACT_TABLES } from '@/lib/db/fact-tables';
import { mapRelationships, partnersCompatible, partnersExact, planSlots, slotsSwapped, type Partners, type Slot } from '@/lib/merge/family-slots';

/**
 * Merging two families (#489, ADR 0064): one family is kept, the other's children,
 * events, sources, photos and notes move onto it, and the other family is removed.
 * The two must share a partner, and one may lack a partner the other has: that
 * partner fills the kept family's empty place. The undo log (ADR 0052) lets revert
 * put back exactly what was there.
 */

const MERGE_TABLES = {
    Families: ['Id'],
    FamilyPerson: ['FamiliesAsChildId', 'ChildrenId'],
    Events: ['Id'],
    Citation: ['Id'],
    MediaLink: ['MediaId', 'OwnerTable', 'OwnerId', 'OwnerFact'],
    NoteLink: ['NoteId', 'OwnerTable', 'OwnerId', 'OwnerFact'],
} as const satisfies Record<string, readonly string[]>;

type MergeTable = keyof typeof MERGE_TABLES;
type MergeOp = UndoOp<MergeTable>;

const TREE_TABLES: ReadonlySet<MergeTable> = new Set(['Families', 'Events', 'Citation']);

export const FAMILY_MERGE_FIELDS = ['marriage', 'type'] as const;
export type FamilyMergeField = (typeof FAMILY_MERGE_FIELDS)[number];
export type FamilyMergeTake = Partial<Record<FamilyMergeField, 'kept' | 'other'>>;
/** For a child in both families, linked differently: whose link the kept family ends with. */
export type FamilyChildTake = Record<number, 'kept' | 'other'>;

const FIELD_COLUMNS: Record<FamilyMergeField, readonly string[]> = {
    marriage: ['MarriageDate', 'MarriagePlaceId', 'MarriagePlaceNameId', 'MarriageRawGedcom', 'MarriageRecorded'],
    type: ['Type'],
};
const COMPARED: Record<FamilyMergeField, readonly string[]> = {
    marriage: ['MarriageDate', 'MarriagePlaceId'],
    type: ['Type'],
};

const isBlank = (r: Row, f: FamilyMergeField) => COMPARED[f].every((c) => blank(r[c]) === null);

export function differingFamilyFields(a: Row, b: Row): FamilyMergeField[] {
    return FAMILY_MERGE_FIELDS.filter((f) => !COMPARED[f].every((c) => blank(a[c]) === blank(b[c])));
}

/** The kept family's value, unless it is empty and the other has one. */
export function defaultFamilyTake(kept: Row, other: Row): FamilyMergeTake {
    const take: FamilyMergeTake = {};
    for (const f of differingFamilyFields(kept, other)) take[f] = isBlank(kept, f) && !isBlank(other, f) ? 'other' : 'kept';
    return take;
}

const partnersOf = (f: Row): Partners => ({
    partner1: (f.Partner1Id ?? f.HusbandId ?? null) as number | null,
    partner2: (f.Partner2Id ?? f.WifeId ?? null) as number | null,
});

const END_TYPES = ['DIV', 'DIVF', 'ANUL', 'SEPA'];

export interface FamilyEnding {
    familyId: number;
    reason: 'Divorce' | 'Annulment' | 'Separation';
    date: string | null;
}

/** The divorce, annulment or separation on either family, if any (the latest on the first that has one). */
export async function findFamilyEnding(exec: Executor, treeId: number, familyIds: number[]): Promise<FamilyEnding | null> {
    const found = await rows(exec,
        `SELECT "FamilyId", "Type", "Date" FROM "Events"
          WHERE "TreeId" = $1 AND "FamilyId" = ANY($2::int[]) AND "Type" = ANY($3::text[])
          ORDER BY "FamilyId", "Id" DESC LIMIT 1`,
        [treeId, familyIds, END_TYPES]);
    if (!found.length) return null;
    const t = found[0].Type as string;
    return {
        familyId: found[0].FamilyId as number,
        reason: t === 'ANUL' ? 'Annulment' : t === 'SEPA' ? 'Separation' : 'Divorce',
        date: (found[0].Date as string | null) ?? null,
    };
}

export type FamilyMergeBlock = 'partners' | 'childIsPartner';

/** Why two family rows can't be merged, or null. */
async function blockFor(exec: Executor, a: Row, b: Row): Promise<FamilyMergeBlock | null> {
    const pa = partnersOf(a);
    const pb = partnersOf(b);
    if (!partnersCompatible(pa, pb)) return 'partners';
    const partners = [pa.partner1, pa.partner2, pb.partner1, pb.partner2].filter((v) => v != null);
    const children = await rows(exec, `SELECT 1 FROM "FamilyPerson" WHERE "FamiliesAsChildId" = ANY($1::int[]) AND "ChildrenId" = ANY($2::int[]) LIMIT 1`, [[a.Id, b.Id], partners]);
    return children.length ? 'childIsPartner' : null;
}

interface FamilyPartnerView { Id: number; FirstName: string | null; LastName: string | null; DisplayFirstName: string | null; Sex: string | null }

export interface FamilyChildView {
    Id: number;
    FirstName: string | null;
    LastName: string | null;
    DisplayFirstName: string | null;
    Sex: string | null;
    BirthDate: string | null;
    partner1: string;
    partner2: string;
}

/** One side of the family merge dialog. */
export interface FamilyMergeSide {
    Id: number;
    Partner1Id: number | null;
    Partner2Id: number | null;
    partners: FamilyPartnerView[];
    MarriageDate: string | null;
    MarriagePlace: string | null;
    MarriagePlaceId: number | null;
    Type: string | null;
    MarriageSources: number;
    children: FamilyChildView[];
    Counts: { children: number; events: number; citations: number; photos: number; notes: number };
}

export async function readFamilyMergeSide(exec: Executor, treeId: number, familyId: number): Promise<FamilyMergeSide | null> {
    const found = await rows(exec,
        `SELECT f."Id", COALESCE(f."Partner1Id", f."HusbandId") AS "Partner1Id", COALESCE(f."Partner2Id", f."WifeId") AS "Partner2Id",
                f."MarriageDate", ${factPlaceTextSql(factPlaceColumnFor('MarriagePlace'), 'f')} AS "MarriagePlace", f."MarriagePlaceId", f."Type",
                (SELECT COUNT(*)::int FROM "Citation" c WHERE c."FactTable" = $3 AND c."FactId" = f."Id" AND c."TreeId" = f."TreeId") AS "MarriageSources",
                (SELECT COUNT(*)::int FROM "Events" e WHERE e."FamilyId" = f."Id" AND e."TreeId" = f."TreeId") AS events,
                (SELECT COUNT(*)::int FROM "Citation" c WHERE c."FactTable" = ANY($4::text[]) AND c."FactId" = f."Id" AND c."TreeId" = f."TreeId") AS citations,
                (SELECT COUNT(*)::int FROM "MediaLink" WHERE "OwnerTable" = 'Families' AND "OwnerId" = f."Id") AS photos,
                (SELECT COUNT(*)::int FROM "NoteLink" WHERE "OwnerTable" = 'Families' AND "OwnerId" = f."Id") AS notes
           FROM "Families" f WHERE f."Id" = $1 AND f."TreeId" = $2`,
        [familyId, treeId, FACT_TABLES.FAMILY_MARRIAGE, [FACT_TABLES.FAMILIES, FACT_TABLES.FAMILY_MARRIAGE]]);
    if (!found.length) return null;
    const r = found[0];
    const partnerIds = [r.Partner1Id, r.Partner2Id].filter((v) => v != null);
    const partners = await rows(exec,
        `SELECT p."Id", p."FirstName", p."LastName", ${effectiveFirstName('p')} AS "DisplayFirstName", p."Sex"
           FROM "People" p WHERE p."Id" = ANY($1::int[]) AND p."TreeId" = $2`, [partnerIds, treeId]);
    const children = await rows(exec,
        `SELECT p."Id", p."FirstName", p."LastName", ${effectiveFirstName('p')} AS "DisplayFirstName", p."Sex", p."BirthDate",
                fp."Partner1Relationship" AS partner1, fp."Partner2Relationship" AS partner2
           FROM "FamilyPerson" fp JOIN "People" p ON p."Id" = fp."ChildrenId" AND p."TreeId" = $2
          WHERE fp."FamiliesAsChildId" = $1
          ORDER BY p."Id"`, [familyId, treeId]);
    const { events, citations, photos, notes, ...side } = r;
    return {
        ...(side as unknown as FamilyMergeSide),
        partners: partnerIds.map((id) => partners.find((p) => p.Id === id)).filter(Boolean) as unknown as FamilyPartnerView[],
        children: children as unknown as FamilyChildView[],
        Counts: { children: children.length, events: events as number, citations: citations as number, photos: photos as number, notes: notes as number },
    };
}

/** Both families, locked, in this tree. */
async function lockFamilies(exec: Executor, treeId: number, ids: number[]): Promise<Row[]> {
    return rows(exec, `SELECT * FROM "Families" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2 ORDER BY "Id" FOR UPDATE`, [ids, treeId]);
}

/** Why two families can't be merged, or null; throws NotFound-shaped error when one is missing. */
export async function findFamilyMergeBlock(exec: Executor, treeId: number, a: number, b: number): Promise<FamilyMergeBlock | null> {
    const found = await rows(exec, `SELECT * FROM "Families" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2`, [[a, b], treeId]);
    const fa = found.find((r) => r.Id === a);
    const fb = found.find((r) => r.Id === b);
    if (!fa || !fb) return null;
    return blockFor(exec, fa, fb);
}

/** A family that could be merged with another, for the picker and the family page's prompt. */
export interface FamilyMergeCandidate {
    Id: number;
    partners: FamilyPartnerView[];
    MarriageDate: string | null;
    children: number;
    /** The same two partners in both families. */
    exact: boolean;
    /** Exact, and neither family ends in a divorce, annulment or separation: worth prompting. */
    prompt: boolean;
}

/**
 * The families that could merge with `familyId`: the same partners, or one place
 * empty on either side. Ordered exact matches first, then by id.
 */
export async function findFamilyMergeCandidates(exec: Executor, treeId: number, familyId: number): Promise<FamilyMergeCandidate[]> {
    const self = (await rows(exec, `SELECT * FROM "Families" WHERE "Id" = $1 AND "TreeId" = $2`, [familyId, treeId]))[0];
    if (!self) return [];
    const mine = partnersOf(self);
    const ids = [mine.partner1, mine.partner2].filter((v) => v != null);
    if (!ids.length) return [];
    const found = await rows(exec,
        `SELECT f.*,
                (SELECT COUNT(*)::int FROM "FamilyPerson" fp WHERE fp."FamiliesAsChildId" = f."Id") AS "ChildCount",
                EXISTS (SELECT 1 FROM "Events" e WHERE e."FamilyId" = f."Id" AND e."TreeId" = f."TreeId" AND e."Type" = ANY($4::text[])) AS "Ended"
           FROM "Families" f
          WHERE f."TreeId" = $1 AND f."Id" <> $2
            AND (COALESCE(f."Partner1Id", f."HusbandId") = ANY($3::int[]) OR COALESCE(f."Partner2Id", f."WifeId") = ANY($3::int[]))
          ORDER BY f."Id"`,
        [treeId, familyId, ids, END_TYPES]);
    const selfEnded = (await findFamilyEnding(exec, treeId, [familyId])) !== null;
    const people = new Map<number, FamilyPartnerView>();
    const allIds = [...new Set(found.flatMap((f) => [partnersOf(f).partner1, partnersOf(f).partner2]).filter((v): v is number => v != null))];
    for (const p of await rows(exec,
        `SELECT p."Id", p."FirstName", p."LastName", ${effectiveFirstName('p')} AS "DisplayFirstName", p."Sex" FROM "People" p WHERE p."Id" = ANY($1::int[]) AND p."TreeId" = $2`,
        [allIds, treeId])) people.set(p.Id as number, p as unknown as FamilyPartnerView);
    const out: FamilyMergeCandidate[] = [];
    for (const f of found) {
        const theirs = partnersOf(f);
        if (!partnersCompatible(mine, theirs)) continue;
        if (await blockFor(exec, self, f)) continue;
        const exact = partnersExact(mine, theirs);
        out.push({
            Id: f.Id as number,
            partners: [theirs.partner1, theirs.partner2].filter((v): v is number => v != null).map((id) => people.get(id)).filter((p): p is FamilyPartnerView => !!p),
            MarriageDate: (f.MarriageDate as string | null) ?? null,
            children: f.ChildCount as number,
            exact,
            prompt: exact && !selfEnded && !f.Ended,
        });
    }
    return out.sort((x, y) => Number(y.exact) - Number(x.exact) || x.Id - y.Id);
}

/** Two families of one person with the same partner (offered after a person merge). */
export interface FamilyDuplicatePair {
    keptId: number;
    otherId: number;
    /** The kept family's two partners. */
    partners: FamilyPartnerView[];
}

/**
 * The first pair of families a person is a partner in with the same other
 * partner, neither ended: offered after a person merge. Null when there is none.
 */
export async function findDuplicateFamilyFor(exec: Executor, treeId: number, personId: number): Promise<FamilyDuplicatePair | null> {
    const families = await rows(exec,
        `SELECT f.* FROM "Families" f
          WHERE f."TreeId" = $1 AND $2 IN (COALESCE(f."Partner1Id", f."HusbandId"), COALESCE(f."Partner2Id", f."WifeId"))
          ORDER BY f."Id"`, [treeId, personId]);
    for (const f of families) {
        for (const c of await findFamilyMergeCandidates(exec, treeId, f.Id as number)) {
            if (!c.prompt || c.Id < (f.Id as number)) continue;
            const side = await readFamilyMergeSide(exec, treeId, f.Id as number);
            if (!side) continue;
            return { keptId: f.Id as number, otherId: c.Id, partners: side.partners };
        }
    }
    return null;
}

const SLOT_COLUMNS: Record<Slot, { id: string; legacy: string; raw: string; rel: string }> = {
    partner1: { id: 'Partner1Id', legacy: 'HusbandId', raw: 'Partner1RawGedcom', rel: 'Partner1Relationship' },
    partner2: { id: 'Partner2Id', legacy: 'WifeId', raw: 'Partner2RawGedcom', rel: 'Partner2Relationship' },
};

const CITATION_DETAIL = ['Note', 'Quay', 'DataText', 'DataDate', 'Even', 'Role', 'Url', 'Part', 'RawGedcom'] as const;

/** Citation `other` adds nothing to `kept`: same source, same page, nothing of its own. */
function sameCitation(kept: Row, other: Row): boolean {
    return kept.SourceId === other.SourceId && kept.FactTable === other.FactTable
        && blank(kept.Page) === blank(other.Page)
        && CITATION_DETAIL.every((c) => blank(other[c]) === null || blank(other[c]) === blank(kept[c]));
}

export interface FamilyMergeSnapshot {
    keptId: number;
    mergedId: number;
    keptLabel: string;
    /** The values not kept, per field, for the log. */
    notKept: Partial<Record<FamilyMergeField, Row>>;
    /** The partner who filled the kept family's empty place, if any. */
    filledPartnerId: number | null;
    moved: Record<'children' | 'events' | 'citations' | 'photos' | 'notes', number>;
    combined: Record<'children' | 'citations' | 'photos' | 'notes', number>;
    ops: MergeOp[];
}

/** The child link's passthrough with its relationship lines dropped (they name slots). */
async function clearedRaw(exec: Executor, link: Row): Promise<Row> {
    const r = (await rows(exec,
        `SELECT NULLIF(rtrim(regexp_replace($1::text, '${relationshipLine('PEDI')}', '', 'gn'), chr(10)), '') AS "FamcRawGedcom",
                NULLIF(rtrim(regexp_replace($2::text, '${relationshipLine('_[FM]REL')}', '', 'gn'), chr(10)), '') AS "ChilRawGedcom"`,
        [link.FamcRawGedcom ?? null, link.ChilRawGedcom ?? null]))[0];
    return { FamcRawGedcom: r.FamcRawGedcom ?? null, ChilRawGedcom: r.ChilRawGedcom ?? null };
}

/**
 * Merge family `otherId` into `keptId`, in the caller's transaction. `take` picks
 * the marriage and type; `children` picks, for a child in both families linked
 * differently, whose link stays (the kept family's by default).
 */
export async function mergeFamilies(
    exec: Executor,
    treeId: number,
    keptId: number,
    otherId: number,
    take: FamilyMergeTake,
    childTake: FamilyChildTake,
    keptLabel: string,
): Promise<FamilyMergeSnapshot> {
    const locked = await lockFamilies(exec, treeId, [keptId, otherId]);
    const kept = locked.find((r) => r.Id === keptId);
    const other = locked.find((r) => r.Id === otherId);
    if (!kept || !other) throw new Error('Family not found');
    if (await blockFor(exec, kept, other)) throw new Error('These two families cannot be merged');

    const log = new UndoLog(exec, MERGE_TABLES);
    const moved = { children: 0, events: 0, citations: 0, photos: 0, notes: 0 };
    const combined = { children: 0, citations: 0, photos: 0, notes: 0 };
    const plan = planSlots(partnersOf(kept), partnersOf(other));
    const swapped = slotsSwapped(plan.map);

    // The kept family's fields, and the partner who fills its empty place.
    const differing = differingFamilyFields(kept, other);
    const defaults = defaultFamilyTake(kept, other);
    const taken = new Set(differing.filter((f) => (take[f] ?? defaults[f]) === 'other'));
    const set: Row = {};
    for (const f of taken) for (const c of FIELD_COLUMNS[f]) set[c] = other[c] ?? null;
    const notKept: Partial<Record<FamilyMergeField, Row>> = {};
    for (const f of differing) {
        const from = taken.has(f) ? kept : other;
        if (isBlank(from, f)) continue;
        notKept[f] = Object.fromEntries(COMPARED[f].map((c) => [c, from[c] ?? null]));
        if (f === 'marriage') {
            notKept[f]!.MarriagePlace = (await rows(exec,
                `SELECT ${factPlaceTextSql(factPlaceColumnFor('MarriagePlace'), 'f')} AS "Place" FROM "Families" f WHERE f."Id" = $1 AND f."TreeId" = $2`,
                [from.Id, treeId]))[0]?.Place ?? null;
        }
    }
    if (plan.fill) {
        const to = SLOT_COLUMNS[plan.fill.slot];
        set[to.id] = plan.fill.personId;
        set[to.legacy] = plan.fill.personId;
        set[to.raw] = other[SLOT_COLUMNS[plan.fill.from].raw] ?? null;
    }

    // Child links, read through the slot map.
    const keptLinks = await rows(exec, `SELECT * FROM "FamilyPerson" WHERE "FamiliesAsChildId" = $1 ORDER BY "ChildrenId"`, [keptId]);
    for (const link of await rows(exec, `SELECT * FROM "FamilyPerson" WHERE "FamiliesAsChildId" = $1 ORDER BY "ChildrenId"`, [otherId])) {
        const rel = mapRelationships({ partner1: link.Partner1Relationship, partner2: link.Partner2Relationship }, plan.map);
        const mapped: Row = { Partner1Relationship: rel.partner1, Partner2Relationship: rel.partner2, ...(swapped ? await clearedRaw(exec, link) : {}) };
        const twin = keptLinks.find((k) => k.ChildrenId === link.ChildrenId);
        if (!twin) {
            await log.update('FamilyPerson', link, { FamiliesAsChildId: keptId, ...mapped });
            moved.children++;
            continue;
        }
        const same = twin.Partner1Relationship === rel.partner1 && twin.Partner2Relationship === rel.partner2;
        if (!same && childTake[link.ChildrenId as number] === 'other') {
            const raw = swapped ? {} : { FamcRawGedcom: link.FamcRawGedcom ?? null, ChilRawGedcom: link.ChilRawGedcom ?? null };
            await log.update('FamilyPerson', twin, { ...mapped, ...raw });
        }
        await log.remove('FamilyPerson', link);
        combined.children++;
    }

    // Family events.
    for (const e of await rows(exec, `SELECT * FROM "Events" WHERE "FamilyId" = $1 AND "TreeId" = $2 ORDER BY "Id"`, [otherId, treeId])) {
        await log.update('Events', e, { FamilyId: keptId });
        moved.events++;
    }

    // Citations on the family and its marriage: one of the same source on the same page becomes one.
    const factTables = [FACT_TABLES.FAMILIES, FACT_TABLES.FAMILY_MARRIAGE];
    const keptCitations = await rows(exec, `SELECT * FROM "Citation" WHERE "FactTable" = ANY($1::text[]) AND "FactId" = $2 AND "TreeId" = $3 ORDER BY "Id"`, [factTables, keptId, treeId]);
    for (const c of await rows(exec, `SELECT * FROM "Citation" WHERE "FactTable" = ANY($1::text[]) AND "FactId" = $2 AND "TreeId" = $3 ORDER BY "Id"`, [factTables, otherId, treeId])) {
        const twin = keptCitations.find((k) => sameCitation(k, c));
        const hasFiles = twin && (await rows(exec,
            `SELECT 1 FROM "MediaLink" WHERE "OwnerTable" = 'Citation' AND "OwnerId" = $1
             UNION ALL SELECT 1 FROM "NoteLink" WHERE "OwnerTable" = 'Citation' AND "OwnerId" = $1 LIMIT 1`, [c.Id])).length > 0;
        if (twin && !hasFiles) { await log.remove('Citation', c); combined.citations++; } else { await log.update('Citation', c, { FactId: keptId }); moved.citations++; }
    }

    // Photo and note links: one per (item, family, fact); one primary per family.
    for (const table of ['MediaLink', 'NoteLink'] as const) {
        const item = table === 'MediaLink' ? 'MediaId' : 'NoteId';
        const counter = table === 'MediaLink' ? 'photos' : 'notes';
        const keptPrimary = (await rows(exec, `SELECT 1 FROM ${q(table)} WHERE "OwnerTable" = 'Families' AND "OwnerId" = $1 AND "IsPrimary" = 1`, [keptId])).length > 0;
        for (const link of await rows(exec, `SELECT * FROM ${q(table)} WHERE "OwnerTable" = 'Families' AND "OwnerId" = $1 ORDER BY ${q(item)}`, [otherId])) {
            const dup = await rows(exec,
                `SELECT 1 FROM ${q(table)} WHERE "OwnerTable" = 'Families' AND "OwnerId" = $1 AND ${q(item)} = $2 AND "OwnerFact" IS NOT DISTINCT FROM $3`,
                [keptId, link[item], link.OwnerFact ?? null]);
            if (dup.length) { await log.remove(table, link); combined[counter]++; continue; }
            await log.update(table, link, { OwnerId: keptId, ...(keptPrimary && link.IsPrimary === 1 ? { IsPrimary: 0 } : {}) });
            moved[counter]++;
        }
    }

    // The kept family takes the chosen values, then the other goes. Always logged.
    await log.update('Families', kept, { ...set, UpdatedAt: new Date().toISOString() });
    await log.remove('Families', other);

    return { keptId, mergedId: otherId, keptLabel, notKept, filledPartnerId: plan.fill?.personId ?? null, moved, combined, ops: log.ops };
}

export function isFamilyMergeSnapshot(v: unknown): v is FamilyMergeSnapshot {
    const s = v as Partial<FamilyMergeSnapshot> | null;
    return !!s && typeof s === 'object' && Number.isInteger(s.keptId) && Number.isInteger(s.mergedId) && isUndoLog(s.ops, MERGE_TABLES);
}

export async function revertFamilyMerge(exec: Executor, treeId: number, snap: FamilyMergeSnapshot): Promise<void> {
    const present = await rows(exec, `SELECT "Id" FROM "Families" WHERE "Id" = ANY($1::int[]) AND "TreeId" = $2`, [[snap.keptId, snap.mergedId], treeId]);
    if (present.some((r) => r.Id === snap.mergedId)) throw new ValidationError('This merge was already reverted');
    if (!present.some((r) => r.Id === snap.keptId)) throw new ValidationError('The kept family no longer exists');
    await replayUndoLog(exec, treeId, snap.ops, MERGE_TABLES, TREE_TABLES);
}

/**
 * Audit entries after a merge that touched the kept family: the family, a child
 * link, an event or citation on it, or a photo or note link. Newest first.
 */
export async function laterFamilyMergeChanges(exec: Executor, treeId: number, mergeEntryId: number, keptId: number): Promise<Row[]> {
    const id = Math.trunc(keptId);
    const path = `$.** ? (@.FamilyId == ${id} || @.FamiliesAsChildId == ${id} || (@.OwnerTable == "Families" && @.OwnerId == ${id})`
        + ` || (@.table == "Families" && @.key.Id == ${id})`
        + ` || ((@.FactTable == "${FACT_TABLES.FAMILIES}" || @.FactTable == "${FACT_TABLES.FAMILY_MARRIAGE}") && @.FactId == ${id}))`;
    return rows(exec,
        `SELECT a.* FROM "AuditLog" a
          WHERE a."TreeId" = $1 AND a."Id" > $2
            AND a."EntityType" NOT IN ('import', 'datacheck', 'place')
            AND NOT COALESCE((a."Changes" -> 'snapshot') ? 'revertOf', false)
            AND NOT EXISTS (SELECT 1 FROM "AuditLog" t WHERE t."TreeId" = $1 AND t."Changes" -> 'snapshot' ->> 'revertOf' = a."Id"::text)
            AND (
              (a."EntityType" = 'family' AND a."EntityId" = $3)
              OR a."Changes" @? $4::jsonpath
              OR (a."EntityType" = 'event' AND a."EntityId" IN (SELECT "Id" FROM "Events" WHERE "FamilyId" = $3 AND "TreeId" = $1))
              OR (a."EntityType" = 'citation' AND a."EntityId" IN (SELECT "Id" FROM "Citation" WHERE "FactTable" = ANY($5::text[]) AND "FactId" = $3 AND "TreeId" = $1))
              OR (a."EntityType" = 'note' AND a."EntityId" IN (SELECT "NoteId" FROM "NoteLink" WHERE "OwnerTable" = 'Families' AND "OwnerId" = $3))
            )
          ORDER BY a."CreatedAt" DESC, a."Id" DESC`,
        [treeId, mergeEntryId, id, path, [FACT_TABLES.FAMILIES, FACT_TABLES.FAMILY_MARRIAGE]]);
}

export const FAMILY_MERGE_SUMMARY = 'family_merge';
export const FAMILY_MERGE_REVERT_SUMMARY = 'family_merge_revert';

export async function auditFamilyMerge(exec: Executor, treeId: number, treeOwnerId: number, userId: number, snap: FamilyMergeSnapshot): Promise<number> {
    const result = await exec.query(
        `INSERT INTO "AuditLog" ("TreeOwnerId", "UserId", "TreeId", "Action", "EntityType", "EntityId", "EntityLabel", "Changes")
         VALUES ($1, $2, $3, 'update', 'family', $4, $5, $6) RETURNING "Id"`,
        [treeOwnerId, userId, treeId, snap.keptId, snap.keptLabel || null, JSON.stringify({ summary: { kind: FAMILY_MERGE_SUMMARY }, merge: snap })],
    );
    return (result.rows[0] as { Id: number }).Id;
}
