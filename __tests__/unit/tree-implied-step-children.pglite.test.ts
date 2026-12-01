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
import { getRelationshipService } from '@/lib/services/relationship';

// Implied stepchildren (#366, ADR 0058). Invented family, with no Step links at
// all: Tom married Ann (Carl, Dora), then Bea in 1898 (Gil); they divorced in 1910.
// Bea had Eve, Fay and the undated Kit with Ned (married 1888), Ivy in 1904 with
// Zed (no marriage), and Jon in 1913 with Uri, whom she married in 1912.

let db: PGlite;
const ids: Record<string, number> = {};

beforeAll(async () => {
  db = await newEmptyClusterDb();
  holder.db = db;
  await initializeSchema(db as unknown as DbExecutor);
  await db.query(`INSERT INTO "Users" ("Id","Email","GoogleId") VALUES (1,'u1@test.local','g-1') ON CONFLICT DO NOTHING`);
  holder.treeId = (await db.query<{ Id: number }>(`INSERT INTO "Trees" ("OwnerId","Name") VALUES (1,'t') RETURNING "Id"`)).rows[0].Id;
  for (const [n, b] of [
    ['Tom', '1868'], ['Ann', '1870'], ['Bea', '1866'], ['Ned', '1860'], ['Zed', '1870'], ['Uri', '1865'],
    ['Carl', '1890'], ['Dora', '1893'], ['Gil', '1899'], ['Eve', '1890'], ['Fay', '1893'], ['Kit', null],
    ['Ivy', '1904'], ['Jon', '1913'],
  ] as const) {
    ids[n] = (await db.query<{ Id: number }>(
      `INSERT INTO "People" ("UserId","TreeId","FirstName","LastName","BirthDate") VALUES (1,$1,$2,'X',$3) RETURNING "Id"`,
      [holder.treeId, n, b],
    )).rows[0].Id;
  }
  const family = async (p1: string, p2: string, married: string | null, kids: string[]) => {
    const fam = (await db.query<{ Id: number }>(
      `INSERT INTO "Families" ("UserId","TreeId","Partner1Id","Partner2Id","MarriageDate") VALUES (1,$1,$2,$3,$4) RETURNING "Id"`,
      [holder.treeId, ids[p1], ids[p2], married],
    )).rows[0].Id;
    for (const k of kids) {
      await db.query(`INSERT INTO "FamilyPerson" ("FamiliesAsChildId","ChildrenId") VALUES ($1,$2)`, [fam, ids[k]]);
    }
    return fam;
  };
  await family('Tom', 'Ann', '1889', ['Carl', 'Dora']);
  const tomBea = await family('Tom', 'Bea', '1898', ['Gil']);
  await db.query(`INSERT INTO "Events" ("UserId","TreeId","Type","Date","FamilyId") VALUES (1,$1,'DIV','1910',$2)`, [holder.treeId, tomBea]);
  await family('Ned', 'Bea', '1888', ['Eve', 'Fay', 'Kit']);
  await family('Zed', 'Bea', null, ['Ivy']);
  await family('Uri', 'Bea', '1912', ['Jon']);
});

const tree = async (id: number) =>
  (await getTreeService({ id, mode: 'descendants', requestedTreeId: null, requestedOwnerId: null, currentUserId: 1 })).tree;
const relate = async (a: string, b: string) =>
  (await getRelationshipService({ person1Id: ids[a], person2Id: ids[b], requestedTreeId: null, requestedOwnerId: null, currentUserId: 1 })).relationship;
const name = (id: number) => Object.keys(ids).find((k) => ids[k] === id);

describe("a spouse's children are stepchildren without a recorded link", () => {
  it("draws Bea's children from before and during the marriage, and undated ones, on Bea's card", async () => {
    const t = await tree(ids.Tom);
    const step = (t.children ?? []).filter((c) => c.step);
    expect(step.map((c) => name(c.id)).sort()).toEqual(['Eve', 'Fay', 'Ivy', 'Kit']);
    expect(step.every((c) => c.otherParentId === ids.Bea)).toBe(true);
  });

  it("leaves out Jon, born after the divorce and after Bea's later marriage", async () => {
    const t = await tree(ids.Tom);
    expect((t.children ?? []).some((c) => c.id === ids.Jon)).toBe(false);
  });

  it("keeps Tom's own children as they were", async () => {
    const own = ((await tree(ids.Tom)).children ?? []).filter((c) => !c.step);
    expect(own.map((c) => [name(c.id), name(c.otherParentId!)])).toEqual([['Carl', 'Ann'], ['Dora', 'Ann'], ['Gil', 'Bea']]);
  });

  it('draws nothing implied for a person with no spouse', async () => {
    expect((await tree(ids.Carl)).children).toBeUndefined();
  });
});

describe('the Relationship tool uses the same rule', () => {
  it('names a spouse\'s child from before the marriage a stepchild, both ways', async () => {
    expect(await relate('Tom', 'Eve')).toBe('Step-child');
    expect(await relate('Eve', 'Tom')).toBe('Step-parent');
  });

  it('describes a child born after the marriage ended through the former spouse', async () => {
    expect(await relate('Tom', 'Jon')).toBe('Child of a former spouse');
    expect(await relate('Jon', 'Tom')).toBe('Parent’s former spouse');
  });
});
