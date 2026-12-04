import { describe, it, expect, beforeAll, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';
import { initializeSchema, type DbExecutor } from '@/lib/db/init-schema';

const holder = vi.hoisted(() => ({ db: null as PGlite | null, treeId: 0 }));

vi.mock('@/lib/db/connection', () => ({
  query: (text: string, params?: unknown[]) => holder.db!.query(text, params as never[]),
  getClient: async () => ({
    query: (text: string, params?: unknown[]) => holder.db!.query(text, params as never[]),
    release: () => {},
  }),
  closePool: async () => {},
}));
vi.mock('@/lib/db/queries/trees', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/trees')>()),
  resolveTreeScope: async () => ({ treeId: holder.treeId, ownerId: 1, role: 'owner' }),
}));

import { getTreeService } from '@/lib/services/tree';

// The chart-edge stubs (#367). Invented family: Tom's birth parents Abe and Ida;
// Lou and May adopted him. Tom and Ann had Dora (1893) and Carl (1890).

let db: PGlite;
const ids: Record<string, number> = {};

beforeAll(async () => {
  db = await newEmptyClusterDb();
  holder.db = db;
  await initializeSchema(db as unknown as DbExecutor);
  await db.query(`INSERT INTO "Users" ("Id","Email","GoogleId") VALUES (1,'u1@test.local','g-1') ON CONFLICT DO NOTHING`);
  holder.treeId = (await db.query<{ Id: number }>(`INSERT INTO "Trees" ("OwnerId","Name") VALUES (1,'t') RETURNING "Id"`)).rows[0].Id;
  for (const [n, b] of [['Tom', '1868'], ['Abe', '1840'], ['Ida', '1844'], ['Lou', '1830'], ['May', '1835'], ['Ann', '1870'], ['Dora', '1893'], ['Carl', '1890']] as const) {
    ids[n] = (await db.query<{ Id: number }>(
      `INSERT INTO "People" ("UserId","TreeId","FirstName","LastName","BirthDate") VALUES (1,$1,$2,'X',$3) RETURNING "Id"`,
      [holder.treeId, n, b],
    )).rows[0].Id;
  }
  const family = async (p1: string, p2: string, kids: [string, string][]) => {
    const fam = (await db.query<{ Id: number }>(
      `INSERT INTO "Families" ("UserId","TreeId","Partner1Id","Partner2Id") VALUES (1,$1,$2,$3) RETURNING "Id"`,
      [holder.treeId, ids[p1], ids[p2]],
    )).rows[0].Id;
    for (const [k, rel] of kids) {
      await db.query(
        `INSERT INTO "FamilyPerson" ("FamiliesAsChildId","ChildrenId","Partner1Relationship","Partner2Relationship") VALUES ($1,$2,$3,$3)`,
        [fam, ids[k], rel],
      );
    }
  };
  await family('Lou', 'May', [['Tom', 'Adoption']]);
  await family('Abe', 'Ida', [['Tom', 'Birth']]);
  await family('Tom', 'Ann', [['Dora', 'Birth'], ['Carl', 'Birth']]);
});

const data = async (id: number, mode: string) =>
  getTreeService({ id, mode, requestedTreeId: null, requestedOwnerId: null, currentUserId: 1 });

describe('the chart-edge stub data', () => {
  it("lists the start person's parent families, birth first, rooted on the first-listed partner", async () => {
    const d = await data(ids.Tom, 'descendants');
    expect(d.rootParentFamilies?.map((f) => [f.kind, f.rootOn, f.parents.map((p) => p.given)])).toEqual([
      ['Birth', ids.Abe, ['Abe', 'Ida']],
      ['Adoption', ids.Lou, ['Lou', 'May']],
    ]);
  });

  it("lists the start person's children, oldest first, with the other parent", async () => {
    const d = await data(ids.Tom, 'ancestors');
    expect(d.rootChildren?.map((c) => [c.given, c.birthYear, c.otherParent?.given])).toEqual([['Carl', 1890, 'Ann'], ['Dora', 1893, 'Ann']]);
  });

  it('is empty at the top of the tree', async () => {
    expect((await data(ids.Abe, 'descendants')).rootParentFamilies).toEqual([]);
  });
});

// The fan chart (#376) picks one parent family and names a non-birth link.
describe('the ancestors tree’s parent tags', () => {
  it('tags each parent with its family and any non-birth link', async () => {
    const d = await data(ids.Tom, 'ancestors');
    const parents = (d.tree.children ?? []).map((c) => [c.name.split(' ')[0], c.parentFamily, c.parentLink ?? null]);
    expect(parents).toEqual([
      ['Lou', 0, 'Adoption'], ['May', 0, 'Adoption'],
      ['Abe', 1, null], ['Ida', 1, null],
    ]);
  });

  it('leaves single-family birth parents untagged', async () => {
    const d = await data(ids.Dora, 'ancestors');
    for (const c of d.tree.children ?? []) {
      expect(c.parentFamily).toBeUndefined();
      expect(c.parentLink).toBeUndefined();
    }
  });
});


// The hourglass (#409) keeps an adopted child and names the link.
describe('the descendants tree’s child links', () => {
  it('tags a child adopted by the person, and leaves birth children untagged', async () => {
    const lou = await data(ids.Lou, 'descendants');
    expect((lou.tree.children ?? []).map((c) => [c.name.split(' ')[0], c.childLink ?? null, c.step ?? null])).toEqual([['Tom', 'Adoption', null]]);
    const tom = await data(ids.Tom, 'descendants');
    for (const c of tom.tree.children ?? []) expect(c.childLink).toBeUndefined();
  });
});
