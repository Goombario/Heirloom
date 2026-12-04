import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';

// Redirect the query layer onto in-memory PGlite (same pattern as local-client).
vi.mock('@/lib/db/connection', async () => await import('@/lib/db/connection.pglite'));

import { resolveOrCreateUser } from '@/lib/auth/provision';
import { query, __setTestDb } from '@/lib/db/connection.pglite';
import { truncateAllTables } from '../setup/pglite-truncate';

let db: PGlite;

beforeAll(async () => {
  db = await newEmptyClusterDb();
  __setTestDb(db);
  await query('SELECT 1'); // boot WASM + run schema init once
});

beforeEach(async () => {
  await truncateAllTables(db);
});

afterAll(async () => {
  __setTestDb(null);
  await db.close();
});

async function userCount(): Promise<number> {
  const r = await query('SELECT COUNT(*)::int AS c FROM "Users"');
  return (r.rows[0] as { c: number }).c;
}

async function methodsOf(userId: number): Promise<string[]> {
  const r = await query(`SELECT "Provider" || ':' || "Subject" AS m FROM "SignInMethods" WHERE "UserId" = $1 ORDER BY 1`, [userId]);
  return (r.rows as { m: string }[]).map((row) => row.m);
}

describe('resolveOrCreateUser (auth provisioning)', () => {
  it('creates a new user on first sign-in', async () => {
    const u = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'g-1' }, email: 'ada@example.com', name: 'Ada', image: null, emailVerified: true });
    expect(u.id).toBeGreaterThan(0);
    expect(u.email).toBe('ada@example.com');
    expect(u.name).toBe('Ada');
    expect(await userCount()).toBe(1);
  });

  it('is idempotent by sign-in method — repeat sign-ins reuse the row', async () => {
    const a = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'g-1' }, email: 'ada@example.com', name: 'Ada', image: null, emailVerified: true });
    const b = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'g-1' }, email: 'ada@example.com', name: 'Ada', image: null, emailVerified: true });
    expect(b.id).toBe(a.id);
    expect(await userCount()).toBe(1);
  });

  it('links a new sign-in method onto an existing row matched by a verified email (no duplicate)', async () => {
    const first = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'old-sub' }, email: 'grace@example.com', name: 'Grace', image: null, emailVerified: true });
    const relinked = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'new-sub' }, email: 'grace@example.com', name: 'Grace H.', image: null, emailVerified: true });
    expect(relinked.id).toBe(first.id);
    expect(await methodsOf(first.id)).toEqual(['google:new-sub', 'google:old-sub']);
    const row = await query('SELECT "Name" FROM "Users" WHERE "Id" = $1', [first.id]);
    expect((row.rows[0] as { Name: string }).Name).toBe('Grace H.');
    expect(await userCount()).toBe(1);
    // Either method now finds the same user.
    const again = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'old-sub' }, email: 'grace@example.com', name: 'Grace', image: null, emailVerified: false });
    expect(again.id).toBe(first.id);
  });

  it('refuses to link an unverified address onto an existing row (#51, L-10)', async () => {
    const first = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'old-sub' }, email: 'grace@example.com', name: 'Grace', image: null, emailVerified: true });
    await expect(resolveOrCreateUser({ signIn: { provider: 'google', subject: 'other-sub' }, email: 'grace@example.com', name: 'Mallory', image: null, emailVerified: false }))
      .rejects.toThrow(/not verified/);
    expect(await methodsOf(first.id)).toEqual(['google:old-sub']);
  });

  it('keeps distinct accounts as separate users, even with one subject at two providers', async () => {
    const a = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'g-a' }, email: 'a@example.com', name: 'A', image: null, emailVerified: true });
    const b = await resolveOrCreateUser({ signIn: { provider: 'google', subject: 'g-b' }, email: 'b@example.com', name: 'B', image: null, emailVerified: true });
    expect(b.id).not.toBe(a.id);
    const c = await resolveOrCreateUser({ signIn: { provider: 'microsoft-entra-id', subject: 'g-a' }, email: 'c@example.com', name: 'C', image: null, emailVerified: true });
    expect(c.id).not.toBe(a.id);
    expect(await userCount()).toBe(3);
  });
});

describe('SignInMethods backfill (schema v79, ADR 0061)', () => {
  it('gives every user with a GoogleId and no method one, once, and never brings back a removed one', async () => {
    const { initializeSchema } = await import('@/lib/db/init-schema');
    const exec = { query: (text: string, params?: unknown[]) => query(text, params) };
    const ins = async (email: string, googleId: string | null) =>
      ((await query(`INSERT INTO "Users" ("Email", "GoogleId") VALUES ($1, $2) RETURNING "Id"`, [email, googleId])).rows[0] as { Id: number }).Id;
    // Rows as an older version wrote them: a GoogleId and no method.
    const ada = await ins('ada@example.com', 'g-ada');
    const desktop = await ins('local@desktop', 'desktop-local');
    const web = await ins('local@web', 'local-web');
    const none = await ins('nobody@example.com', null);

    await initializeSchema(exec);
    expect(await methodsOf(ada)).toEqual(['google:g-ada']);
    expect(await methodsOf(desktop)).toEqual(['local:desktop-local']);
    expect(await methodsOf(web)).toEqual(['local:local-web']);
    expect(await methodsOf(none)).toEqual([]);

    // Idempotent, and a user who already has a method is left alone.
    await query(`INSERT INTO "SignInMethods" ("UserId", "Provider", "Subject") VALUES ($1, 'microsoft-entra-id', 'ms-ada')`, [ada]);
    await initializeSchema(exec);
    expect(await methodsOf(ada)).toEqual(['google:g-ada', 'microsoft-entra-id:ms-ada']);
    await query(`DELETE FROM "SignInMethods" WHERE "UserId" = $1 AND "Provider" = 'google'`, [ada]);
    await initializeSchema(exec);
    expect(await methodsOf(ada)).toEqual(['microsoft-entra-id:ms-ada']);

    // A user made from now on needs no GoogleId.
    const fresh = await resolveOrCreateUser({ signIn: { provider: 'microsoft-entra-id', subject: 'ms-new' }, email: 'new@example.com', name: null, image: null, emailVerified: true });
    const row = await query('SELECT "GoogleId" FROM "Users" WHERE "Id" = $1', [fresh.id]);
    expect((row.rows[0] as { GoogleId: string | null }).GoogleId).toBeNull();
  });
});
