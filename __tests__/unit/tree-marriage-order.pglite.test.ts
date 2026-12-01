import { describe, it, expect, beforeAll, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';
import { initializeSchema, type DbExecutor } from '@/lib/db/init-schema';
import { computeStandardLayout } from '@/lib/tree/layout/standardLayout';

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

import { getTreeService, inMarriageOrder } from '@/lib/services/tree';

// #348: a person's partners are drawn in marriage order, earliest first.
// Invented family (from #309): Clara was widowed by Henry (m. 1876), with a
// daughter Daisy, then married Walter (m. 1882), with sons Abel and Bert. The
// Walter family is stored first.

let db: PGlite;
const ids: Record<string, number> = {};

beforeAll(async () => {
  db = await newEmptyClusterDb();
  holder.db = db;
  await initializeSchema(db as unknown as DbExecutor);
  await db.query(`INSERT INTO "Users" ("Id","Email","GoogleId") VALUES (1,'u1@test.local','g-1') ON CONFLICT DO NOTHING`);
  holder.treeId = (await db.query<{ Id: number }>(`INSERT INTO "Trees" ("OwnerId","Name") VALUES (1,'t') RETURNING "Id"`)).rows[0].Id;
  const person = async (name: string, sex: 'M' | 'F', birth: string) =>
    (await db.query<{ Id: number }>(
      `INSERT INTO "People" ("UserId","TreeId","FirstName","LastName","Sex","BirthDate") VALUES (1,$1,$2,'X',$3,$4) RETURNING "Id"`,
      [holder.treeId, name, sex, birth],
    )).rows[0].Id;
  const family = async (p1: number, p2: number, married: string | null, kids: number[]) => {
    const fam = (await db.query<{ Id: number }>(
      `INSERT INTO "Families" ("UserId","TreeId","Partner1Id","Partner2Id","MarriageDate") VALUES (1,$1,$2,$3,$4) RETURNING "Id"`,
      [holder.treeId, p1, p2, married],
    )).rows[0].Id;
    for (const k of kids) await db.query(`INSERT INTO "FamilyPerson" VALUES ($1,$2)`, [fam, k]);
  };
  for (const [n, s, b] of [
    ['Clara', 'F', '1855'], ['Henry', 'M', '1850'], ['Walter', 'M', '1852'],
    ['Daisy', 'F', '1877'], ['Abel', 'M', '1883'], ['Bert', 'M', '1885'],
    ['Ivan', 'M', '1860'], ['Ana', 'F', '1861'], ['Una', 'F', '1862'], ['Bea', 'F', '1863'],
  ] as const) ids[n] = await person(n, s, b);
  await family(ids.Walter, ids.Clara, '1882', [ids.Abel, ids.Bert]);
  await family(ids.Henry, ids.Clara, '1876-05-02', [ids.Daisy]);
  // Ivan: stored A (1900), U (undated), B (1890). The undated one keeps its slot.
  await family(ids.Ivan, ids.Ana, '1900', []);
  await family(ids.Ivan, ids.Una, null, []);
  await family(ids.Ivan, ids.Bea, '1890', []);
  // #349 drawn case: Rosa married the brothers Tom then Sam, both Olga's sons.
  for (const [n, sx, b] of [['Olga', 'F', '1830'], ['Leif', 'M', '1828'], ['Tom', 'M', '1850'], ['Sam', 'M', '1852'], ['Rosa', 'F', '1853']] as const) ids[n] = await person(n, sx, b);
  await family(ids.Olga, ids.Leif, null, [ids.Tom, ids.Sam]);
  await family(ids.Tom, ids.Rosa, '1872', []);
  await family(ids.Sam, ids.Rosa, '1880', []);
});

const tree = (id: number) =>
  getTreeService({ id, mode: 'descendants', requestedTreeId: null, requestedOwnerId: null, currentUserId: 1 });

describe('partners in marriage order (#348)', () => {
  it('draws the earlier marriage first, with its children first', async () => {
    const data = await tree(ids.Clara);
    expect(data.tree.spouses.map((s) => s.id)).toEqual([ids.Henry, ids.Walter]);
    expect(data.tree.children?.map((c) => c.id)).toEqual([ids.Daisy, ids.Abel, ids.Bert]);
  });

  it('puts each partner over their own children, so no line crosses', async () => {
    const out = computeStandardLayout((await tree(ids.Clara)).tree, 'descendants', 'vertical');
    const x = (id: string) => out.nodes.find((n) => n.id === id)!.position.x;
    const henry = out.nodes.find((n) => n.data.person.id === ids.Henry && n.data.isSpouse)!;
    const walter = out.nodes.find((n) => n.data.person.id === ids.Walter && n.data.isSpouse)!;
    expect(henry.position.x).toBeLessThan(walter.position.x);
    expect(x(`person-${ids.Daisy}`)).toBeLessThan(x(`person-${ids.Abel}`));
    expect(x(`person-${ids.Abel}`)).toBeLessThan(x(`person-${ids.Bert}`));
  });

  it('keeps an undated marriage in its stored place', async () => {
    const data = await tree(ids.Ivan);
    expect(data.tree.spouses.map((s) => s.id)).toEqual([ids.Bea, ids.Una, ids.Ana]);
  });
});

describe('inMarriageOrder', () => {
  const f = (MarriageDate: string | null, tag: string) => ({ MarriageDate, tag });
  it('sorts dated marriages among their own slots', () => {
    const order = inMarriageOrder([f('1900', 'a'), f(null, 'u'), f('1890-03', 'b'), f('1890-01-15', 'c')]);
    expect(order.map((o) => o.tag)).toEqual(['c', 'u', 'b', 'a']);
  });
  it('leaves an all-undated list alone', () => {
    expect(inMarriageOrder([f(null, 'x'), f('', 'y')]).map((o) => o.tag)).toEqual(['x', 'y']);
  });
});

describe('stacked-card hint (#349)', () => {
  it("flags a partner whose other marriage isn't drawn", async () => {
    const data = await tree(ids.Walter);
    expect(data.tree.spouses.find((sp) => sp.id === ids.Clara)?.otherMarriage).toBe(true);
  });

  it('sends that marriage along for the faded step-family (#350)', async () => {
    const data = await tree(ids.Walter);
    const clara = data.tree.spouses.find((sp) => sp.id === ids.Clara)!;
    // Daisy is already on the chart as Walter's implied stepchild (#366), so she
    // rides along marked as drawn.
    expect(clara.otherFamilies?.map((f) => [f.partner.id, f.children.map((c) => [c.id, c.repeat])])).toEqual([[ids.Henry, [[ids.Daisy, true]]]]);
  });

  it('leaves partners with no other marriage alone', async () => {
    const data = await tree(ids.Clara);
    expect(data.tree.spouses.map((sp) => sp.otherMarriage)).toEqual([undefined, undefined]);
  });

  it('leaves a marriage that is drawn elsewhere on the chart alone', async () => {
    const data = await tree(ids.Olga);
    const rosaCards = (data.tree.children ?? []).flatMap((c) => c.spouses.filter((sp) => sp.id === ids.Rosa));
    expect(rosaCards).toHaveLength(2);
    expect(rosaCards.every((sp) => sp.otherMarriage === undefined)).toBe(true);
  });
});
