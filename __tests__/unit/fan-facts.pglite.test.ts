import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';
import { initializeSchema, type DbExecutor } from '@/lib/db/init-schema';
import { truncateAllTables } from '../setup/pglite-truncate';

/**
 * `getFanFactsService` on PGlite (#394): the fan chart's research lookup, which the
 * local build runs in the browser. Sourcing must match the People list's rules.
 */

const holder = vi.hoisted(() => ({ db: null as PGlite | null }));

vi.mock('@/lib/db/connection', () => ({
    query: (text: string, params?: unknown[]) => holder.db!.query(text, params as never[]),
    getClient: () => { throw new Error('not used by getFanFactsService'); },
    closePool: async () => {},
}));
vi.mock('@/lib/db/queries/sharing', () => ({
    getTreeSharingPermission: async () => null,
}));

import { getFanFactsService } from '@/lib/services/fan-facts';
import { getAllPeople } from '@/lib/db/queries/people';

const USER = 1;
let db: PGlite;

beforeAll(async () => {
    db = await newEmptyClusterDb();
    holder.db = db;
    await initializeSchema(db as unknown as DbExecutor);
});

afterEach(async () => {
    await truncateAllTables(db);
});

async function seed() {
    await db.query(`INSERT INTO "Users" ("Id","Email","GoogleId") VALUES (${USER},'a@test.local','google-a')`);
    await db.query(`INSERT INTO "Trees" ("Id","OwnerId","Name") VALUES (${USER},${USER},'My Tree')`);
    // Gazetteer: England > Kent > "Maidstone, Kent"; and a place that names its country.
    await db.query(`INSERT INTO "Places" ("Id","UserId","TreeId","Name") VALUES
        (1,${USER},${USER},'England'), (2,${USER},${USER},'Kent'), (3,${USER},${USER},'Maidstone, Kent'), (4,${USER},${USER},'Stockholm, Sweden')`);
    await db.query(`UPDATE "Places" SET "ParentId" = 1 WHERE "Id" = 2`);
    await db.query(`UPDATE "Places" SET "ParentId" = 2 WHERE "Id" = 3`);
    await db.query(`INSERT INTO "People" ("Id","UserId","TreeId","FirstName","LastName","BirthDate","BirthPlaceId") VALUES
        (10,${USER},${USER},'Ann','Holt','1 JAN 1900',3),
        (11,${USER},${USER},'Nils','Berg','1870',4),
        (12,${USER},${USER},'Ruth','Holt',NULL,NULL)`);
    // Ann's parents' family lists her as a child; Nils and Ruth have none.
    await db.query(`INSERT INTO "Families" ("Id","UserId","TreeId","Partner1Id") VALUES (20,${USER},${USER},12)`);
    await db.query(`INSERT INTO "FamilyPerson" ("FamiliesAsChildId","ChildrenId") VALUES (20,10)`);
    // Ann: birth cited, one uncited event -> 1 of 2.
    await db.query(`INSERT INTO "Events" ("Id","UserId","TreeId","PersonId","Type","Date") VALUES (30,${USER},${USER},10,'Residence','1920')`);
    await db.query(`INSERT INTO "Sources" ("Id","TreeId","Title") VALUES (40,${USER},'Parish register')`);
    await db.query(`INSERT INTO "Citation" ("OwnerId","TreeId","SourceId","FactTable","FactId") VALUES (${USER},${USER},40,'PersonBirth',10)`);
    // Ann: a photo linked and the same photo tagged (counted once), and a PDF (not a photo).
    await db.query(`INSERT INTO "Media" ("Id","UserId","TreeId","Title","ContentType") VALUES
        (50,${USER},${USER},'Portrait','image/jpeg'), (51,${USER},${USER},'Will','application/pdf')`);
    await db.query(`INSERT INTO "MediaLink" ("MediaId","OwnerTable","OwnerId") VALUES (50,'People',10), (51,'People',10)`);
    await db.query(`INSERT INTO "MediaTag" ("MediaId","PersonId","RegionX","RegionY","RegionW","RegionH") VALUES (50,10,10,10,20,20)`);
    // Nils: two notes.
    await db.query(`INSERT INTO "Note" ("Id","OwnerId","TreeId","Text") VALUES (60,${USER},${USER},'a'), (61,${USER},${USER},'b')`);
    await db.query(`INSERT INTO "NoteLink" ("NoteId","OwnerTable","OwnerId") VALUES (60,'People',11), (61,'People',11)`);
    // An open case about Nils, a closed one about Ruth.
    await db.query(`INSERT INTO "Cases" ("Id","UserId","TreeId","Title","Status") VALUES
        (70,${USER},${USER},'Nils in Sweden','in_progress'), (71,${USER},${USER},'Done','closed')`);
    await db.query(`INSERT INTO "CasePerson" ("CaseId","PersonId") VALUES (70,11), (71,12)`);
}

describe('getFanFactsService (PGlite)', () => {
    it('returns country, counts, parents and open cases per person', async () => {
        await seed();
        const { people } = await getFanFactsService({ requestedTreeId: null, requestedOwnerId: null, currentUserId: USER });
        const by = new Map(people.map((p) => [p.id, p]));
        expect(by.get(10)).toMatchObject({ country: 'England', totalFacts: 2, sourcedFacts: 1, photos: 1, notes: 0, noParents: false, openCases: [] });
        expect(by.get(11)).toMatchObject({ country: 'Sweden', notes: 2, noParents: true, openCases: [{ id: 70, title: 'Nils in Sweden' }] });
        expect(by.get(12)).toMatchObject({ country: null, totalFacts: 0, noParents: true, openCases: [] });
    });

    it('agrees with the People list on sourcing', async () => {
        await seed();
        const { people } = await getFanFactsService({ requestedTreeId: null, requestedOwnerId: null, currentUserId: USER });
        const list = await getAllPeople(USER);
        for (const row of list) {
            const f = people.find((p) => p.id === row.Id)!;
            expect([f.totalFacts, f.sourcedFacts]).toEqual([Number(row.TotalFacts), Number(row.SourcedFacts)]);
        }
    });
});
