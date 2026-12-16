import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';
import { query, __setTestDb } from '@/lib/db/connection.pglite';
import { truncateAllTables } from '../setup/pglite-truncate';
import { resolveDefaultTree } from '@/lib/db/queries/trees';
import { getMergeLaterChanges, revertAuditEntry } from '@/lib/db/queries/audit';
import {
  duplicateFamilyForPersonService, familyMergeCandidatesService, mergeFamiliesService, mergeSourcesService,
  previewFamilyMergeService, previewSourceMergeService,
} from '@/lib/services/record-merge';
import { mergePeopleService } from '@/lib/services/person-merge';

vi.mock('@/lib/db/connection', async () => await import('@/lib/db/connection.pglite'));

// #489, ADR 0064: a source or family merge moves everything onto the kept record,
// and its one audit entry reverts both records to exactly how they were.

const USER_ID = 990489;

type Row = Record<string, unknown>;

const TABLES: Record<string, string> = {
  Sources: '"Id"',
  Families: '"Id"',
  FamilyPerson: '"FamiliesAsChildId", "ChildrenId"',
  Events: '"Id"',
  Citation: '"Id"',
  MediaLink: '"MediaId", "OwnerTable", "OwnerId", "OwnerFact"',
  NoteLink: '"NoteId", "OwnerTable", "OwnerId", "OwnerFact"',
  People: '"Id"',
};

async function dump(): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  for (const [table, order] of Object.entries(TABLES)) {
    out[table] = ((await query(`SELECT to_jsonb(t) AS r FROM "${table}" t ORDER BY ${order}`)).rows as { r: Row }[]).map((x) => x.r);
  }
  return JSON.parse(JSON.stringify(out));
}

async function one<T = Row>(sql: string, params: unknown[] = []): Promise<T> {
  return (await query(sql, params)).rows[0] as T;
}

async function lastAudit(): Promise<Row> {
  return one(`SELECT * FROM "AuditLog" ORDER BY "Id" DESC LIMIT 1`);
}

describe('Source and family merge (#489)', () => {
  let db: PGlite;
  let treeId: number;
  const scope = () => ({ requestedTreeId: treeId, requestedOwnerId: null, currentUserId: USER_ID });

  const person = async (first: string, last: string, extra: Row = {}) => {
    const cols = ['UserId', 'TreeId', 'FirstName', 'LastName', ...Object.keys(extra)];
    const vals = [USER_ID, treeId, first, last, ...Object.values(extra)];
    return (await one<{ Id: number }>(`INSERT INTO "People" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING "Id"`, vals)).Id;
  };
  const source = async (title: string, extra: Row = {}) => {
    const cols = ['OwnerId', 'TreeId', 'Title', ...Object.keys(extra)];
    const vals = [USER_ID, treeId, title, ...Object.values(extra)];
    return (await one<{ Id: number }>(`INSERT INTO "Sources" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING "Id"`, vals)).Id;
  };
  const cite = async (sourceId: number, table: string, id: number, extra: Row = {}) => {
    const cols = ['OwnerId', 'TreeId', 'FactTable', 'FactId', 'SourceId', ...Object.keys(extra)];
    const vals = [USER_ID, treeId, table, id, sourceId, ...Object.values(extra)];
    return (await one<{ Id: number }>(`INSERT INTO "Citation" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING "Id"`, vals)).Id;
  };
  const family = async (p1: number | null, p2: number | null, extra: Row = {}) => {
    const cols = ['UserId', 'TreeId', 'Partner1Id', 'Partner2Id', 'HusbandId', 'WifeId', ...Object.keys(extra)];
    const vals = [USER_ID, treeId, p1, p2, p1, p2, ...Object.values(extra)];
    return (await one<{ Id: number }>(`INSERT INTO "Families" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING "Id"`, vals)).Id;
  };
  const child = (familyId: number, childId: number, r1 = 'Birth', r2 = 'Birth') =>
    query(`INSERT INTO "FamilyPerson" ("FamiliesAsChildId", "ChildrenId", "Partner1Relationship", "Partner2Relationship") VALUES ($1, $2, $3, $4)`, [familyId, childId, r1, r2]);
  const media = async () => (await one<{ Id: number }>(`INSERT INTO "Media" ("UserId", "TreeId", "Title", "FileSize") VALUES ($1, $2, 'p.jpg', 10) RETURNING "Id"`, [USER_ID, treeId])).Id;

  beforeAll(async () => {
    db = await newEmptyClusterDb();
    __setTestDb(db);
    await query('SELECT 1');
  });

  beforeEach(async () => {
    await truncateAllTables(db);
    await query('INSERT INTO "Users" ("Id", "Email", "GoogleId") VALUES ($1, $2, $3)', [USER_ID, `rm-${USER_ID}@test.local`, `rm-${USER_ID}`]);
    treeId = await resolveDefaultTree(USER_ID);
  });

  afterAll(async () => {
    __setTestDb(null);
    await db.close();
  });

  describe('sources', () => {
    let kept: number;
    let other: number;
    let thomas: number;
    let william: number;

    beforeEach(async () => {
      thomas = await person('Thomas', 'Hartley');
      william = await person('William', 'Hartley');
      kept = await source('1881 England Census', { Author: 'General Register Office', RepositoryName: 'The National Archives', CallNumber: 'RG11', PublicationInfo: 'Kew' });
      other = await source('1881 England, Wales & Scotland Census', { Author: 'General Register Office', RepositoryName: 'FamilySearch', PublicationInfo: 'Online database', Text: 'Household of Thomas' });
      await cite(kept, 'PersonBirth', thomas, { Page: 'p. 4' });
      await cite(other, 'PersonBirth', thomas, { Page: 'p. 4' });
      await cite(other, 'PersonBirth', thomas, { Page: 'p. 9' });
      await cite(other, 'PersonBirth', william, { Page: 'p. 4', DataText: 'William, son' });
      const photo = await media();
      await query(`INSERT INTO "MediaLink" ("MediaId", "OwnerTable", "OwnerId", "IsPrimary") VALUES ($1, 'Sources', $2, 0), ($1, 'Sources', $3, 0)`, [photo, kept, other]);
      const lone = await media();
      await query(`INSERT INTO "MediaLink" ("MediaId", "OwnerTable", "OwnerId", "IsPrimary") VALUES ($1, 'Sources', $2, 0)`, [lone, other]);
    });

    it('previews what differs and fills empty fields from the other by default', async () => {
      const preview = await previewSourceMergeService({ ...scope(), aId: kept, bId: other });
      expect(preview.differing).toEqual(['title', 'published', 'repository', 'text']);
      expect(preview.defaults).toEqual({ title: 'kept', published: 'kept', repository: 'kept', text: 'other' });
      expect(preview.a.Counts).toEqual({ citations: 1, photos: 1, notes: 0 });
      expect(preview.b.Repository).toBe('FamilySearch');
    });

    it('moves citations, combines identical ones, keeps chosen fields, and reverts exactly', async () => {
      const before = await dump();
      const result = await mergeSourcesService({ ...scope(), keptId: kept, otherId: other, take: { published: 'other' } });
      expect(result.keptId).toBe(kept);

      const s = await one(`SELECT * FROM "Sources" WHERE "Id" = $1`, [kept]);
      expect(s.Title).toBe('1881 England Census');
      expect(s.PublicationInfo).toBe('Online database');
      expect(s.CallNumber).toBe('RG11');
      expect(s.Text).toBe('Household of Thomas');
      expect((await query(`SELECT 1 FROM "Sources" WHERE "Id" = $1`, [other])).rows).toHaveLength(0);
      // p. 4 on Thomas became one; p. 9 and William's (with a transcription) moved.
      const cites = (await query(`SELECT "FactId", "Page" FROM "Citation" WHERE "SourceId" = $1 ORDER BY "Id"`, [kept])).rows;
      expect(cites).toEqual([{ FactId: thomas, Page: 'p. 4' }, { FactId: thomas, Page: 'p. 9' }, { FactId: william, Page: 'p. 4' }]);
      const links = (await query(`SELECT "IsPrimary" FROM "MediaLink" WHERE "OwnerTable" = 'Sources' AND "OwnerId" = $1 ORDER BY "MediaId"`, [kept])).rows;
      expect(links).toEqual([{ IsPrimary: 0 }, { IsPrimary: 0 }]);

      const entry = await lastAudit();
      expect(entry.EntityType).toBe('source');
      const merge = (entry.Changes as { merge: Row }).merge;
      expect(merge.moved).toEqual({ citations: 2, photos: 1, notes: 0 });
      expect(merge.combined).toEqual({ citations: 1, photos: 1, notes: 0 });
      expect((merge.notKept as Row).title).toEqual({ Title: '1881 England, Wales & Scotland Census' });

      await revertAuditEntry(entry.Id as number, treeId, USER_ID, USER_ID);
      expect(await dump()).toEqual(before);
      const trail = await lastAudit();
      expect((trail.Changes as { summary: Row }).summary.kind).toBe('source_merge_revert');
      await expect(revertAuditEntry(trail.Id as number, treeId, USER_ID, USER_ID)).rejects.toThrow(/can't be reverted/);
    });

    it('reverts a later citation edit on the kept source first', async () => {
      const before = await dump();
      await mergeSourcesService({ ...scope(), keptId: kept, otherId: other });
      const mergeEntry = await lastAudit();
      // A later change written as the app writes it: a citation of the kept source.
      const c = await cite(kept, 'People', william);
      await query(
        `INSERT INTO "AuditLog" ("TreeOwnerId", "UserId", "TreeId", "Action", "EntityType", "EntityId", "EntityLabel", "Changes")
         VALUES ($1, $1, $2, 'create', 'citation', $3, 'cite', $4)`,
        [USER_ID, treeId, c, JSON.stringify({ snapshot: { FactTable: 'People', FactId: william, SourceId: kept } })]);
      const later = await getMergeLaterChanges(mergeEntry.Id as number, treeId);
      expect(later.map((e) => e.EntityId)).toEqual([c]);
      await revertAuditEntry(mergeEntry.Id as number, treeId, USER_ID, USER_ID);
      expect(await dump()).toEqual(before);
    });

    it('refuses a merge with view permission or the same source', async () => {
      await expect(mergeSourcesService({ ...scope(), keptId: kept, otherId: kept })).rejects.toThrow(/two different/);
      await expect(mergeSourcesService({ ...scope(), keptId: kept, otherId: other, take: { nope: 'other' } })).rejects.toThrow(/Unknown field/);
    });
  });

  describe('families', () => {
    let thomas: number;
    let margaret: number;
    let william: number;
    let ellen: number;
    let arthur: number;
    let kept: number;
    let other: number;

    beforeEach(async () => {
      thomas = await person('Thomas', 'Hartley', { Sex: 'M' });
      margaret = await person('Margaret', 'Pell', { Sex: 'F' });
      william = await person('William', 'Hartley', { BirthDate: '1867' });
      ellen = await person('Ellen', 'Hartley', { BirthDate: '1870' });
      arthur = await person('Arthur', 'Hartley', { BirthDate: '1874' });
      kept = await family(thomas, margaret, { MarriageDate: '18 JUN 1866' });
      // The other copy has the partners the other way round.
      other = await family(margaret, thomas, { MarriageDate: '1866' });
      await child(kept, william);
      await child(kept, ellen);
      // Other: William as Margaret's stepchild (slot 1 = Margaret), Arthur adopted by both.
      await child(other, william, 'Step', 'Birth');
      await child(other, arthur, 'Adoption', 'Adoption');
      const src = await source('Marriage register');
      await cite(src, 'FamilyMarriage', kept, { Page: '12' });
      await cite(src, 'FamilyMarriage', other, { Page: '12' });
      await cite(src, 'Families', other, { Page: '13' });
      await query(`INSERT INTO "Events" ("UserId", "TreeId", "Type", "Date", "FamilyId") VALUES ($1, $2, 'Residence', '1871', $3)`, [USER_ID, treeId, other]);
    });

    it('offers only same-partner or one-missing families, and prompts only exact, unended ones', async () => {
      const onlyThomas = await family(thomas, null);
      const stranger = await person('John', 'Smith');
      await family(thomas, stranger);
      const candidates = await familyMergeCandidatesService({ ...scope(), familyId: kept });
      expect(candidates.map((c) => [c.Id, c.exact, c.prompt])).toEqual([[other, true, true], [onlyThomas, false, false]]);

      await query(`INSERT INTO "Events" ("UserId", "TreeId", "Type", "Date", "FamilyId") VALUES ($1, $2, 'DIV', '1880', $3)`, [USER_ID, treeId, other]);
      const after = await familyMergeCandidatesService({ ...scope(), familyId: kept });
      expect(after.find((c) => c.Id === other)?.prompt).toBe(false);
      const preview = await previewFamilyMergeService({ ...scope(), aId: kept, bId: other });
      expect(preview.ended).toEqual({ familyId: other, reason: 'Divorce', date: '1880' });
    });

    it('lines up swapped slots, moves children, events and sources, and reverts exactly', async () => {
      const before = await dump();
      const preview = await previewFamilyMergeService({ ...scope(), aId: kept, bId: other });
      expect(preview.blocked).toBeNull();
      expect(preview.differing).toEqual(['marriage']);

      await mergeFamiliesService({ ...scope(), keptId: kept, otherId: other, children: { [william]: 'other' } });
      const links = (await query(`SELECT "ChildrenId", "Partner1Relationship", "Partner2Relationship" FROM "FamilyPerson" WHERE "FamiliesAsChildId" = $1 ORDER BY "ChildrenId"`, [kept])).rows;
      // Kept slot 1 is Thomas: William becomes Thomas's birth child, Margaret's stepchild.
      expect(links).toEqual([
        { ChildrenId: william, Partner1Relationship: 'Birth', Partner2Relationship: 'Step' },
        { ChildrenId: ellen, Partner1Relationship: 'Birth', Partner2Relationship: 'Birth' },
        { ChildrenId: arthur, Partner1Relationship: 'Adoption', Partner2Relationship: 'Adoption' },
      ]);
      const fam = await one(`SELECT * FROM "Families" WHERE "Id" = $1`, [kept]);
      expect([fam.Partner1Id, fam.Partner2Id, fam.MarriageDate]).toEqual([thomas, margaret, '18 JUN 1866']);
      expect((await query(`SELECT 1 FROM "Families" WHERE "Id" = $1`, [other])).rows).toHaveLength(0);
      expect((await one(`SELECT COUNT(*)::int AS n FROM "Events" WHERE "FamilyId" = $1`, [kept])).n).toBe(1);
      const cites = (await query(`SELECT "FactTable", "Page" FROM "Citation" WHERE "FactId" = $1 ORDER BY "Id"`, [kept])).rows;
      expect(cites).toEqual([{ FactTable: 'FamilyMarriage', Page: '12' }, { FactTable: 'Families', Page: '13' }]);

      const entry = await lastAudit();
      expect(entry.EntityType).toBe('family');
      expect(entry.EntityLabel).toBe('Thomas Hartley & Margaret Pell');
      await revertAuditEntry(entry.Id as number, treeId, USER_ID, USER_ID);
      expect(await dump()).toEqual(before);
    });

    it('fills the empty partner place from the other family', async () => {
      const lone = await family(thomas, null);
      await child(lone, arthur, 'Birth', 'Foster');
      const before = await dump();
      await mergeFamiliesService({ ...scope(), keptId: lone, otherId: kept });
      const fam = await one(`SELECT * FROM "Families" WHERE "Id" = $1`, [lone]);
      expect([fam.Partner1Id, fam.Partner2Id, fam.HusbandId, fam.WifeId]).toEqual([thomas, margaret, thomas, margaret]);
      expect(fam.MarriageDate).toBe('18 JUN 1866');
      const entry = await lastAudit();
      await revertAuditEntry(entry.Id as number, treeId, USER_ID, USER_ID);
      expect(await dump()).toEqual(before);
    });

    it('refuses families with different partners, or where a child is a partner', async () => {
      const stranger = await person('John', 'Smith');
      const otherCouple = await family(thomas, stranger);
      await expect(mergeFamiliesService({ ...scope(), keptId: kept, otherId: otherCouple })).rejects.toThrow(/can't be merged/);
      const odd = await family(thomas, null);
      await child(odd, margaret);
      expect((await previewFamilyMergeService({ ...scope(), aId: kept, bId: odd })).blocked).toBe('childIsPartner');
    });

    it('offers the family merge after a person merge leaves two copies', async () => {
      const tom = await person('Tom', 'Hartley', { Sex: 'M' });
      await query(`DELETE FROM "Families" WHERE "Id" = $1`, [other]);
      await query(`DELETE FROM "FamilyPerson" WHERE "FamiliesAsChildId" = $1`, [other]);
      const tomFamily = await family(tom, margaret);
      await mergePeopleService({ ...scope(), keptId: thomas, otherId: tom });
      expect(await duplicateFamilyForPersonService({ ...scope(), personId: thomas })).toMatchObject({ keptId: kept, otherId: tomFamily, partners: [{ Id: thomas }, { Id: margaret }] });
    });
  });
});
