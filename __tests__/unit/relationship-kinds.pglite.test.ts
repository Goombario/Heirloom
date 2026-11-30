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

import { getRelationshipService } from '@/lib/services/relationship';

// Invented family. Olga and Leif's sons Tom and Sam both married Rosa in turn:
// Tom first (no children), Sam later (Wen). Tom also married Ann (Lin); Ann had
// Pip with Ned before. Max married Uma (Dot), then Bea, whose daughter Eve is
// listed in that marriage as Max's stepchild; Max and Bea had Gus.

let db: PGlite;
const ids: Record<string, number> = {};

beforeAll(async () => {
  db = await newEmptyClusterDb();
  holder.db = db;
  await initializeSchema(db as unknown as DbExecutor);
  await db.query(`INSERT INTO "Users" ("Id","Email","GoogleId") VALUES (1,'u1@test.local','g-1') ON CONFLICT DO NOTHING`);
  holder.treeId = (await db.query<{ Id: number }>(`INSERT INTO "Trees" ("OwnerId","Name") VALUES (1,'t') RETURNING "Id"`)).rows[0].Id;
  for (const n of ['Olga', 'Leif', 'Tom', 'Sam', 'Rosa', 'Ann', 'Ned', 'Wen', 'Lin', 'Pip', 'Max', 'Uma', 'Bea', 'Dot', 'Eve', 'Gus']) {
    ids[n] = (await db.query<{ Id: number }>(
      `INSERT INTO "People" ("UserId","TreeId","FirstName","LastName") VALUES (1,$1,$2,'X') RETURNING "Id"`, [holder.treeId, n],
    )).rows[0].Id;
  }
  const family = async (p1: string, p2: string, kids: [string, string?, string?][]) => {
    const fam = (await db.query<{ Id: number }>(
      `INSERT INTO "Families" ("UserId","TreeId","Partner1Id","Partner2Id") VALUES (1,$1,$2,$3) RETURNING "Id"`,
      [holder.treeId, ids[p1], ids[p2]],
    )).rows[0].Id;
    for (const [k, r1 = 'Birth', r2 = 'Birth'] of kids) {
      await db.query(
        `INSERT INTO "FamilyPerson" ("FamiliesAsChildId","ChildrenId","Partner1Relationship","Partner2Relationship") VALUES ($1,$2,$3,$4)`,
        [fam, ids[k], r1, r2],
      );
    }
  };
  await family('Leif', 'Olga', [['Tom'], ['Sam']]);
  await family('Tom', 'Rosa', []);
  await family('Sam', 'Rosa', [['Wen']]);
  await family('Ned', 'Ann', [['Pip']]);
  await family('Tom', 'Ann', [['Lin']]);
  await family('Max', 'Uma', [['Dot']]);
  await family('Max', 'Bea', [['Eve', 'Step', 'Birth'], ['Gus']]);
});

const rel = async (a: string, b: string) =>
  (await getRelationshipService({ person1Id: ids[a], person2Id: ids[b], requestedTreeId: null, requestedOwnerId: null, currentUserId: 1 })).relationship;

describe('relationship names', () => {
  it('names a blood relation before a shorter path through a marriage', async () => {
    expect(await rel('Wen', 'Lin')).toBe('1st cousin');
  });

  it('names a half-sibling: one shared parent, a different other one', async () => {
    expect(await rel('Pip', 'Lin')).toBe('Half-sibling');
    expect(await rel('Eve', 'Gus')).toBe('Half-sibling');
  });

  it('keeps full siblings as siblings', async () => {
    expect(await rel('Tom', 'Sam')).toBe('Sibling');
  });

  it('names a recorded stepchild link as step, both ways', async () => {
    expect(await rel('Max', 'Eve')).toBe('Step-child');
    expect(await rel('Eve', 'Max')).toBe('Step-parent');
  });

  it('names a path across a marriage in the middle as a step-relation', async () => {
    expect(await rel('Dot', 'Eve')).toBe('Step-sibling');
  });

  it("names a parent's spouse a step-parent even with no stepchild link", async () => {
    expect(await rel('Uma', 'Gus')).toBe('Step-child');
    expect(await rel('Gus', 'Uma')).toBe('Step-parent');
  });

  it("names a spouse's parent a parent-in-law, and back", async () => {
    expect(await rel('Rosa', 'Olga')).toBe('Parent-in-law');
    expect(await rel('Olga', 'Rosa')).toBe('Child-in-law');
  });

  it('still names spouses and in-laws', async () => {
    expect(await rel('Tom', 'Rosa')).toBe('Spouse');
    expect(await rel('Sam', 'Ann')).toBe('Sibling-in-law');
    expect(await rel('Lin', 'Olga')).toBe('Grandparent');
  });
});
