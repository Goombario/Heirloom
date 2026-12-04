import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';
import { initializeSchema, type DbExecutor } from '@/lib/db/init-schema';
import { truncateAllTables } from '../setup/pglite-truncate';

/**
 * `getPedigreeFactsService` on PGlite (#410): the pedigree chart's boxes, which the
 * local build reads in the browser. Dates stay as stored; places come as text.
 */

const holder = vi.hoisted(() => ({ db: null as PGlite | null }));

vi.mock('@/lib/db/connection', () => ({
    query: (text: string, params?: unknown[]) => holder.db!.query(text, params as never[]),
    getClient: () => { throw new Error('not used by getPedigreeFactsService'); },
    closePool: async () => {},
}));
vi.mock('@/lib/db/queries/sharing', () => ({
    getTreeSharingPermission: async () => null,
}));

import { getPedigreeFactsService } from '@/lib/services/pedigree-facts';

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
    await db.query(`INSERT INTO "Trees" ("Id","OwnerId","Name") VALUES (${USER},${USER},'My Tree'), (2,${USER},'Other')`);
    await db.query(`INSERT INTO "Places" ("Id","UserId","TreeId","Name") VALUES (1,${USER},${USER},'Leeds'), (2,${USER},${USER},'Kingston')`);
    await db.query(`INSERT INTO "People" ("Id","UserId","TreeId","FirstName","LastName","BirthDate","BirthPlaceId","DeathDate","DeathPlaceId") VALUES
        (10,${USER},${USER},'Sam','Holt','12 MAR 1890',1,'1958',2),
        (11,${USER},${USER},'Eva','Lind',NULL,NULL,NULL,NULL),
        (12,${USER},2,'Not','Here','1900',NULL,NULL,NULL)`);
    await db.query(`INSERT INTO "Families" ("Id","UserId","TreeId","Partner1Id","Partner2Id","MarriageDate","MarriagePlaceId") VALUES
        (20,${USER},${USER},10,11,'1919',1)`);
    // A lone parent's family has no marriage to show.
    await db.query(`INSERT INTO "Families" ("Id","UserId","TreeId","Partner1Id") VALUES (21,${USER},${USER},11)`);
}

describe('getPedigreeFactsService (PGlite)', () => {
    it("returns each person's birth and death and each couple's marriage, in this tree only", async () => {
        await seed();
        const { people, marriages } = await getPedigreeFactsService({ requestedTreeId: null, requestedOwnerId: null, currentUserId: USER });
        const by = new Map(people.map((p) => [p.id, p]));
        expect(by.get(10)).toEqual({ id: 10, birthDate: '12 MAR 1890', birthPlace: 'Leeds', deathDate: '1958', deathPlace: 'Kingston' });
        expect(by.get(11)).toEqual({ id: 11, birthDate: null, birthPlace: null, deathDate: null, deathPlace: null });
        expect(by.has(12)).toBe(false);
        expect(marriages).toEqual([{ partners: [10, 11], date: '1919', place: 'Leeds' }]);
    });
});
