import { describe, it, expect, beforeAll, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';
import { initializeSchema, type DbExecutor } from '@/lib/db/init-schema';
import { computeStandardLayout } from '@/lib/tree/layout/standardLayout';
import type { TreeNode } from '@/app/components/tree/types';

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

// Stepchildren recorded per partner (#982) on the tree. Invented family, shaped
// like an FTM export: Tom married Ann first (Cal, Dee), then Bea. Bea's
// daughters Eve and Fay are listed twice: in her own partnerless family, and in
// her marriage to Tom with `_FREL Step`.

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
  const family = async (p1: number | null, p2: number | null, married: string | null, kids: [number, string, string][]) => {
    const fam = (await db.query<{ Id: number }>(
      `INSERT INTO "Families" ("UserId","TreeId","Partner1Id","Partner2Id","MarriageDate") VALUES (1,$1,$2,$3,$4) RETURNING "Id"`,
      [holder.treeId, p1, p2, married],
    )).rows[0].Id;
    for (const [k, r1, r2] of kids) {
      await db.query(
        `INSERT INTO "FamilyPerson" ("FamiliesAsChildId","ChildrenId","Partner1Relationship","Partner2Relationship") VALUES ($1,$2,$3,$4)`,
        [fam, k, r1, r2],
      );
    }
  };
  for (const [n, s, b] of [
    ['Tom', 'M', '1950'], ['Ann', 'F', '1951'], ['Bea', 'F', '1952'],
    ['Cal', 'M', '1975'], ['Dee', 'F', '1977'], ['Eve', 'F', '1976'], ['Fay', 'F', '1979'],
    ['Hal', 'M', '1974'], ['Ivy', 'F', '2001'],
  ] as const) ids[n] = await person(n, s, b);
  await family(ids.Tom, ids.Ann, '1974', [[ids.Cal, 'Birth', 'Birth'], [ids.Dee, 'Birth', 'Birth']]);
  await family(ids.Tom, ids.Bea, '2001', [[ids.Eve, 'Step', 'Birth'], [ids.Fay, 'Step', 'Birth']]);
  await family(null, ids.Bea, null, [[ids.Eve, 'Birth', 'Birth'], [ids.Fay, 'Birth', 'Birth']]);
  // Eve married Hal and had Ivy: Tom's step-grandchild.
  await family(ids.Hal, ids.Eve, '2000', [[ids.Ivy, 'Birth', 'Birth']]);
});

const tree = async (id: number) =>
  (await getTreeService({ id, mode: 'descendants', requestedTreeId: null, requestedOwnerId: null, currentUserId: 1 })).tree;
const kids = (t: TreeNode) => (t.children ?? []).map((c) => ({ id: c.id, other: c.otherParentId, step: c.step, repeat: c.repeat }));

describe("the step-parent's own chart", () => {
  it("draws the partner's children as faded step-children of that partner", async () => {
    const t = await tree(ids.Tom);
    expect(kids(t)).toEqual([
      { id: ids.Cal, other: ids.Ann, step: undefined, repeat: undefined },
      { id: ids.Dee, other: ids.Ann, step: undefined, repeat: undefined },
      { id: ids.Eve, other: ids.Bea, step: true, repeat: undefined },
      { id: ids.Fay, other: ids.Bea, step: true, repeat: undefined },
    ]);
  });

  it("hangs them on dashed lines from the birth parent's card", async () => {
    const out = computeStandardLayout(await tree(ids.Tom), 'descendants', 'vertical');
    const bea = out.nodes.find((n) => n.data.person.id === ids.Bea && n.data.isSpouse)!;
    const eve = out.nodes.find((n) => n.type === 'person' && n.data.person.id === ids.Eve)!;
    const line = out.edges.find((e) => e.target === eve.id && e.type !== 'spouse')!;
    expect(line.source).toBe(bea.id);
    expect(line.style?.strokeDasharray).toBe('6,4');
  });

  it('draws both of his marriages on solid lines', async () => {
    const out = computeStandardLayout(await tree(ids.Tom), 'descendants', 'vertical');
    const marriages = out.edges.filter((e) => e.type === 'spouse');
    expect(marriages.filter((e) => e.source === out.nodes.find((n) => n.type === 'person' && n.data.person.id === ids.Tom && !n.data.isSpouse)!.id)).toHaveLength(2);
    const tomCard = out.nodes.find((n) => n.type === 'person' && n.data.person.id === ids.Tom && !n.data.isSpouse)!;
    expect(marriages.filter((e) => e.source === tomCard.id).every((e) => e.style?.strokeDasharray === undefined)).toBe(true);
  });

  it("dashes the step-child's own marriage and her children's lines too", async () => {
    const out = computeStandardLayout(await tree(ids.Tom), 'descendants', 'vertical');
    const card = (id: number) => out.nodes.find((n) => n.type === 'person' && n.data.person.id === id)!;
    const eveMarriage = out.edges.find((e) => e.type === 'spouse' && e.target === card(ids.Hal).id)!;
    expect(eveMarriage.style?.strokeDasharray).toBe('5,5');
    const ivyLine = out.edges.find((e) => e.target === card(ids.Ivy).id && e.type !== 'spouse')!;
    expect(ivyLine.style?.strokeDasharray).toBe('6,4');
    // Their cards are faded too; his own children's are not.
    expect([ids.Eve, ids.Hal, ids.Ivy].every((id) => card(id).data.stepLine)).toBe(true);
    expect(card(ids.Cal).data.stepLine).toBeUndefined();
    // His own children's lines stay solid.
    expect(out.edges.find((e) => e.target === card(ids.Cal).id && e.type !== 'spouse')!.style?.strokeDasharray).toBeUndefined();
  });

  it("gives the partner no other-marriages hint for her children already drawn", async () => {
    const t = await tree(ids.Tom);
    expect(t.spouses.find((s) => s.id === ids.Bea)?.otherMarriage).toBeUndefined();
  });
});

describe("the birth parent's chart", () => {
  it('draws each child once, as her own, not as a repeat', async () => {
    const t = await tree(ids.Bea);
    expect(kids(t)).toEqual([
      { id: ids.Eve, other: undefined, step: undefined, repeat: undefined },
      { id: ids.Fay, other: undefined, step: undefined, repeat: undefined },
      // Tom's children with Ann, born before he married Bea: her implied
      // stepchildren (#366), on Tom's card.
      { id: ids.Cal, other: ids.Tom, step: true, repeat: undefined },
      { id: ids.Dee, other: ids.Tom, step: true, repeat: undefined },
    ]);
  });

  it('hangs them on solid lines from her own card', async () => {
    const out = computeStandardLayout(await tree(ids.Bea), 'descendants', 'vertical');
    const bea = out.nodes.find((n) => n.type === 'person' && n.data.person.id === ids.Bea && !n.data.isSpouse)!;
    for (const kid of [ids.Eve, ids.Fay]) {
      const card = out.nodes.find((n) => n.type === 'person' && n.data.person.id === kid)!;
      const line = out.edges.find((e) => e.target === card.id && e.type !== 'spouse')!;
      expect(line.source).toBe(bea.id);
      expect(line.style?.strokeDasharray).toBeUndefined();
    }
    // Her own line, grandchildren included, is solid in her chart.
    expect(out.edges.filter((e) => e.type === 'spouse').every((e) => e.style?.strokeDasharray === undefined)).toBe(true);
    const ivy = out.nodes.find((n) => n.type === 'person' && n.data.person.id === ids.Ivy)!;
    expect(out.edges.find((e) => e.target === ivy.id && e.type !== 'spouse')!.style?.strokeDasharray).toBeUndefined();
    expect(ivy.data.stepLine).toBeUndefined();
  });

  it("still sends the partner's first marriage for the faded step-family", async () => {
    const t = await tree(ids.Bea);
    const tom = t.spouses.find((s) => s.id === ids.Tom)!;
    expect(tom.otherFamilies?.map((f) => [f.partner.id, f.children.map((c) => c.id)])).toEqual([[ids.Ann, [ids.Cal, ids.Dee]]]);
  });
});

describe("the first wife's chart", () => {
  it("keeps the second marriage's children in the faded step-family", async () => {
    const t = await tree(ids.Ann);
    const tom = t.spouses.find((s) => s.id === ids.Tom)!;
    expect(tom.otherFamilies?.map((f) => [f.partner.id, f.children.map((c) => c.id)])).toEqual([[ids.Bea, [ids.Eve, ids.Fay]]]);
  });
});
