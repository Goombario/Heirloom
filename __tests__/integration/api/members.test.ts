import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { GET as LIST, POST as INVITE } from '@/app/api/members/route';
import { PATCH, DELETE } from '@/app/api/members/[id]/route';
import { GET as LOG } from '@/app/api/members/log/route';
import { GET as ME } from '@/app/api/members/me/route';
import { GET as CHECK } from '@/app/api/members/check/route';
import { GET as REQUESTS, DELETE as DECLINE } from '@/app/api/members/requests/route';
import { createShareService, listPendingSharesService } from '@/lib/services/sharing';
import { getFirstMemberRequestAsker } from '@/lib/db/queries/members';
import { GET as STORAGE, PUT as STORAGE_PUT } from '@/app/api/members/storage/route';
import { getOwnerQuota } from '@/lib/services/media-quota';
import { resolveDefaultTree } from '@/lib/db/queries/trees';
import { getUserFromRequest } from '@/lib/auth/get-user-from-request';
import { auth } from '@/lib/auth/auth';
import { admitSignIn } from '@/lib/auth/membership';
import { query } from '@/lib/db/connection';
import { initializeMembershipSchema, reconcileMembership } from '@/lib/db/init-membership';
import { createRequest, parseResponse, TEST_USER, TEST_USER_2 } from '../../setup/test-helpers';
import { hasTestDatabase } from '../../setup/db-helpers';

// The real NextAuth instance can't run here; the live-session test feeds it a session.
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));

/**
 * Hosted membership (#656, ADR 0029): the admin API, the sign-in admission, and the
 * per-request check. Rows this file makes use the members.test domain or the two
 * seeded test users, and only those are cleaned up, so a shared dev database keeps
 * its own members. Tests that need the whole table (open sign-in, bootstrap, the
 * one-time seed) run only when it holds nothing else.
 */
const describeIf = hasTestDatabase() ? describe : describe.skip;
const DOMAIN = '@members.test';
const exec = { query: (sql: string, params?: unknown[]) => query(sql, params) };

const adminCaller = { ...TEST_USER };
const memberCaller = { ...TEST_USER_2 };

async function cleanup() {
  const ids = [TEST_USER.id, TEST_USER_2.id];
  await query(`DELETE FROM "MemberLog" WHERE "Email" LIKE $1 OR "ActorId" = ANY($2) OR "Email" = ANY($3)`,
    [`%${DOMAIN}`, ids, [TEST_USER.email, TEST_USER_2.email]]);
  await query(`DELETE FROM "Members" WHERE "Email" LIKE $1 OR "UserId" = ANY($2) OR "Email" = ANY($3)`,
    [`%${DOMAIN}`, ids, [TEST_USER.email, TEST_USER_2.email]]);
  await query(`DELETE FROM "Media" WHERE "TreeId" IN (SELECT t."Id" FROM "Trees" t JOIN "Users" u ON u."Id" = t."OwnerId" WHERE u."Email" LIKE $1)`, [`%${DOMAIN}`]);
  await query(`DELETE FROM "TreeSharing" WHERE "SharedWithId" IN (SELECT "Id" FROM "Users" WHERE "Email" LIKE $1)`, [`%${DOMAIN}`]);
  await query(`DELETE FROM "Trees" WHERE "OwnerId" IN (SELECT "Id" FROM "Users" WHERE "Email" LIKE $1)`, [`%${DOMAIN}`]);
  await query(`DELETE FROM "Users" WHERE "Email" LIKE $1`, [`%${DOMAIN}`]);
}

async function addActive(user: typeof TEST_USER, role: 'admin' | 'member') {
  const r = await query(
    `INSERT INTO "Members" ("Email", "UserId", "GoogleId", "Role", "Status", "Origin", "ActivatedAt")
     VALUES ($1, $2, $3, $4, 'active', 'invite', CURRENT_TIMESTAMP) RETURNING "Id"`,
    [user.email, user.id, user.googleId, role],
  );
  return (r.rows[0] as { Id: number }).Id;
}

async function memberRow(email: string) {
  const r = await query(`SELECT * FROM "Members" WHERE "Email" = $1`, [email]);
  return r.rows[0] as { Id: number; Status: string; Role: string; UserId: number | null; GoogleId: string | null } | undefined;
}

/** True when the table holds only this file's rows, so whole-table tests are safe. */
async function tableIsOurs(): Promise<boolean> {
  const r = await query(
    `SELECT COUNT(*)::int AS n FROM "Members" WHERE "Email" NOT LIKE $1 AND "Email" <> ALL($2)`,
    [`%${DOMAIN}`, [TEST_USER.email, TEST_USER_2.email]],
  );
  return (r.rows[0] as { n: number }).n === 0;
}

function as(caller: typeof TEST_USER | null) {
  vi.mocked(getUserFromRequest).mockResolvedValue(caller);
}

describeIf('Members API (ADR 0029)', () => {
  beforeAll(async () => {
    // Postgres creates these at startup; the PGlite suite never does (static build).
    await initializeMembershipSchema(exec);
  });

  beforeEach(async () => {
    vi.unstubAllEnvs();
    await cleanup();
    await addActive(TEST_USER, 'admin');
    as(adminCaller);
  });

  afterAll(async () => {
    await cleanup();
    vi.mocked(getUserFromRequest).mockResolvedValue({ ...TEST_USER });
  });

  it('lists members with what each reaches through sharing', async () => {
    await addActive(TEST_USER_2, 'member');
    const res = await LIST();
    expect(res.status).toBe(200);
    const body = await parseResponse<{ members: { Email: string; Role: string; Status: string }[]; count: number }>(res);
    const emails = body.members.map((m) => m.Email);
    expect(emails).toEqual(expect.arrayContaining([TEST_USER.email, TEST_USER_2.email]));
  });

  it('totals media bytes per member over the trees they own, in one list (#70)', async () => {
    const user = async (name: string) => {
      const r = await query(`INSERT INTO "Users" ("Email", "GoogleId") VALUES ($1, $2) RETURNING "Id"`, [`${name}${DOMAIN}`, `g-${name}`]);
      const id = (r.rows[0] as { Id: number }).Id;
      await query(
        `INSERT INTO "Members" ("Email", "UserId", "GoogleId", "Role", "Status", "Origin", "ActivatedAt")
         VALUES ($1, $2, $3, 'member', 'active', 'invite', CURRENT_TIMESTAMP)`,
        [`${name}${DOMAIN}`, id, `g-${name}`],
      );
      return id;
    };
    const tree = async (owner: number) =>
      (await query(`INSERT INTO "Trees" ("OwnerId", "Name") VALUES ($1, 'Storage') RETURNING "Id"`, [owner])).rows[0] as { Id: number };
    const media = (owner: number, treeId: number, size: number) =>
      query(`INSERT INTO "Media" ("UserId", "TreeId", "Title", "FileSize") VALUES ($1, $2, 'm', $3)`, [owner, treeId, size]);

    const owner = await user('owner');
    const sharer = await user('sharer');
    const empty = await user('empty');
    const a = await tree(owner);
    const b = await tree(owner);
    await media(owner, a.Id, 1000);
    await media(owner, a.Id, 2500);
    await media(owner, a.Id, 0); // a placeholder counts zero
    await media(owner, b.Id, 500);
    // A tree shared with someone still counts toward its owner only.
    await query(`INSERT INTO "TreeSharing" ("OwnerId", "SharedWithId", "TreeId", "Permission") VALUES ($1, $2, $3, 'edit')`, [owner, sharer, a.Id]);

    const body = await parseResponse<{ members: { UserId: number; StorageBytes: number; TreesOwned: number; TreesEdit: number }[] }>(await LIST());
    const row = (id: number) => body.members.find((m) => m.UserId === id)!;
    expect(row(owner)).toMatchObject({ StorageBytes: 4000, TreesOwned: 2 });
    expect(row(sharer)).toMatchObject({ StorageBytes: 0, TreesOwned: 0, TreesEdit: 1 });
    expect(row(empty)).toMatchObject({ StorageBytes: 0, TreesOwned: 0 });
  });

  it('refuses every members route to a non-admin', async () => {
    await addActive(TEST_USER_2, 'member');
    as(memberCaller);
    expect((await LIST()).status).toBe(403);
    expect((await INVITE(createRequest('/api/members', { method: 'POST', body: { email: `x${DOMAIN}` } }))).status).toBe(403);
    expect((await LOG(createRequest('/api/members/log'))).status).toBe(403);
    const adminId = (await memberRow(TEST_USER.email))!.Id;
    const patch = await PATCH(createRequest(`/api/members/${adminId}`, { method: 'PATCH', body: { status: 'revoked' } }), { params: Promise.resolve({ id: String(adminId) }) });
    expect(patch.status).toBe(403);
    expect((await parseResponse<{ isAdmin: boolean }>(await ME())).isAdmin).toBe(false);
  });

  it('returns 401 without a session', async () => {
    as(null);
    expect((await LIST()).status).toBe(401);
  });

  it('invites an address, refuses a duplicate, and logs it', async () => {
    const email = `Anna${DOMAIN}`;
    const res = await INVITE(createRequest('/api/members', { method: 'POST', body: { email: ` ${email} `, role: 'member' } }));
    expect(res.status).toBe(201);
    const { member } = await parseResponse<{ member: { Email: string; Status: string; Role: string } }>(res);
    expect(member).toMatchObject({ Email: email.toLowerCase(), Status: 'invited', Role: 'member' });

    const again = await INVITE(createRequest('/api/members', { method: 'POST', body: { email } }));
    expect(again.status).toBe(409);
    expect((await parseResponse<{ code: string }>(again)).code).toBe('already_listed');

    const log = await parseResponse<{ entries: { Action: string; Email: string; ActorId: number }[] }>(await LOG(createRequest('/api/members/log')));
    expect(log.entries[0]).toMatchObject({ Action: 'invited', Email: email.toLowerCase(), ActorId: TEST_USER.id });
  });

  it('rejects a malformed address or role', async () => {
    expect((await INVITE(createRequest('/api/members', { method: 'POST', body: { email: 'not-an-email' } }))).status).toBe(400);
    expect((await INVITE(createRequest('/api/members', { method: 'POST', body: { email: `a${DOMAIN}`, role: 'owner' } }))).status).toBe(400);
  });

  it('refuses to demote or revoke the last admin, in the service', async () => {
    const id = (await memberRow(TEST_USER.email))!.Id;
    const params = { params: Promise.resolve({ id: String(id) }) };
    const demote = await PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { role: 'member' } }), params);
    expect(demote.status).toBe(409);
    expect((await parseResponse<{ code: string }>(demote)).code).toBe('last_admin');
    const revoke = await PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { status: 'revoked' } }), { params: Promise.resolve({ id: String(id) }) });
    expect(revoke.status).toBe(409);
    expect((await memberRow(TEST_USER.email))).toMatchObject({ Role: 'admin', Status: 'active' });
  });

  it('lets one of two admins step down, then keeps the other', async () => {
    const otherId = await addActive(TEST_USER_2, 'admin');
    const myId = (await memberRow(TEST_USER.email))!.Id;
    const res = await PATCH(createRequest(`/api/members/${myId}`, { method: 'PATCH', body: { role: 'member' } }), { params: Promise.resolve({ id: String(myId) }) });
    expect(res.status).toBe(200);
    as(memberCaller);
    const last = await PATCH(createRequest(`/api/members/${otherId}`, { method: 'PATCH', body: { status: 'revoked' } }), { params: Promise.resolve({ id: String(otherId) }) });
    expect(last.status).toBe(409);
  });

  it('revokes and restores, keeping the row and the shares', async () => {
    const id = await addActive(TEST_USER_2, 'member');
    const params = () => ({ params: Promise.resolve({ id: String(id) }) });
    expect((await PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { status: 'revoked' } }), params())).status).toBe(200);
    expect(await memberRow(TEST_USER_2.email)).toMatchObject({ Status: 'revoked', UserId: TEST_USER_2.id });
    // A revoked row can't change role until it's restored.
    expect((await PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { role: 'admin' } }), params())).status).toBe(409);
    expect((await PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { status: 'active' } }), params())).status).toBe(200);
    expect(await memberRow(TEST_USER_2.email)).toMatchObject({ Status: 'active' });
    const actions = (await query(`SELECT "Action" FROM "MemberLog" WHERE "MemberId" = $1 ORDER BY "Id"`, [id])).rows.map((r) => (r as { Action: string }).Action);
    expect(actions).toEqual(['revoked', 'restored']);
  });

  it('cancels an unused invitation by deleting it, and only an invitation', async () => {
    await INVITE(createRequest('/api/members', { method: 'POST', body: { email: `cancel${DOMAIN}` } }));
    const id = (await memberRow(`cancel${DOMAIN}`))!.Id;
    expect((await DELETE(createRequest(`/api/members/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id: String(id) }) })).status).toBe(200);
    expect(await memberRow(`cancel${DOMAIN}`)).toBeUndefined();
    const adminId = (await memberRow(TEST_USER.email))!.Id;
    expect((await DELETE(createRequest(`/api/members/${adminId}`, { method: 'DELETE' }), { params: Promise.resolve({ id: String(adminId) }) })).status).toBe(409);
  });

  it('answers the Share tree check with one boolean and whether the caller may invite', async () => {
    await addActive(TEST_USER_2, 'member');
    const check = async (email: string) => parseResponse<{ member: boolean; canInvite: boolean }>(
      await CHECK(createRequest(`/api/members/check?email=${encodeURIComponent(email)}`)));
    expect(await check(TEST_USER_2.email)).toEqual({ member: true, canInvite: true, invited: false });
    expect(await check(`nobody${DOMAIN}`)).toEqual({ member: false, canInvite: true, invited: false });
    as(memberCaller);
    expect(await check(`nobody${DOMAIN}`)).toEqual({ member: false, canInvite: false, invited: false });
    as(adminCaller);
    await INVITE(createRequest('/api/members', { method: 'POST', body: { email: `nobody${DOMAIN}`, role: 'member' } }));
    as(memberCaller);
    expect(await check(`nobody${DOMAIN}`)).toEqual({ member: false, canInvite: false, invited: true });
  });

  describe('requests from members (#494)', () => {
    const ASKED = `dan${DOMAIN}`;
    let treeId: number;
    const share = async (owner: number, email: string, tree = treeId) => {
      await query(`INSERT INTO "PendingShares" ("OwnerId", "TreeId", "Email", "Permission") VALUES ($1, $2, $3, 'view')`, [owner, tree, email]);
    };
    const requests = async () =>
      parseResponse<{ requests: { email: string; asks: { askedBy: { id: number }; treeId: number; permission: string }[] }[]; count: number }>(await REQUESTS());
    const decline = (email: unknown) => DECLINE(createRequest('/api/members/requests', { method: 'DELETE', body: { email } }));
    const me = async () => parseResponse<{ isAdmin: boolean; requests: number }>(await ME());

    beforeEach(async () => {
      await query(`DELETE FROM "PendingShares" WHERE "Email" LIKE $1`, [`%${DOMAIN}`]);
      await addActive(TEST_USER_2, 'member');
      treeId = await resolveDefaultTree(TEST_USER_2.id);
    });

    afterAll(async () => {
      await query(`DELETE FROM "PendingShares" WHERE "Email" LIKE $1`, [`%${DOMAIN}`]);
    });

    it('lists a member\'s waiting share to an address with no member row as a request, and counts it on /me', async () => {
      await share(TEST_USER_2.id, ASKED);
      const body = await requests();
      const mine = body.requests.filter((r) => r.email.endsWith(DOMAIN));
      expect(mine).toEqual([{ email: ASKED, asks: [expect.objectContaining({ treeId, permission: 'view', askedBy: expect.objectContaining({ id: TEST_USER_2.id }) })] }]);
      expect((await me()).requests).toBeGreaterThanOrEqual(1);
    });

    it('drops the request once the address is invited, and the sharer sees it added', async () => {
      await share(TEST_USER_2.id, ASKED);
      await INVITE(createRequest('/api/members', { method: 'POST', body: { email: ASKED, role: 'member' } }));
      expect((await requests()).requests.some((r) => r.email === ASKED)).toBe(false);
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', TEST_USER.email);
      const pending = await listPendingSharesService({ currentUserId: TEST_USER_2.id });
      expect(pending.find((p) => p.Email === ASKED)?.MemberStatus).toBe('added');
    });

    it('marks a waiting share as waiting for an admin while no row exists', async () => {
      await share(TEST_USER_2.id, ASKED);
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', TEST_USER.email);
      const pending = await listPendingSharesService({ currentUserId: TEST_USER_2.id });
      expect(pending.find((p) => p.Email === ASKED)?.MemberStatus).toBe('waiting');
    });

    it('leaves out the admin\'s own shares and those of a revoked member', async () => {
      const adminTree = await resolveDefaultTree(TEST_USER.id);
      await share(TEST_USER.id, `own${DOMAIN}`, adminTree);
      await share(TEST_USER_2.id, ASKED);
      await query(`UPDATE "Members" SET "Status" = 'revoked', "RevokedAt" = CURRENT_TIMESTAMP WHERE "UserId" = $1`, [TEST_USER_2.id]);
      const emails = (await requests()).requests.map((r) => r.email);
      expect(emails).not.toContain(`own${DOMAIN}`);
      expect(emails).not.toContain(ASKED);
    });

    it('declines by deleting the waiting shares for that address, and 404s when none wait', async () => {
      await share(TEST_USER_2.id, ASKED);
      const res = await decline(` ${ASKED.toUpperCase()} `);
      expect(res.status).toBe(200);
      expect(await parseResponse<{ declined: number }>(res)).toEqual({ declined: 1 });
      const left = await query(`SELECT 1 FROM "PendingShares" WHERE "Email" = $1`, [ASKED]);
      expect(left.rows).toHaveLength(0);
      expect((await decline(ASKED)).status).toBe(404);
      expect((await decline('not an address')).status).toBe(400);
    });

    it('refuses to decline an address an admin already invited', async () => {
      await share(TEST_USER_2.id, ASKED);
      await INVITE(createRequest('/api/members', { method: 'POST', body: { email: ASKED, role: 'member' } }));
      expect((await decline(ASKED)).status).toBe(404);
      const left = await query(`SELECT 1 FROM "PendingShares" WHERE "Email" = $1`, [ASKED]);
      expect(left.rows).toHaveLength(1);
    });

    it('names the asker only for the first request for an address (#498)', async () => {
      const id = async (email: string) =>
        ((await query(`SELECT "Id" FROM "PendingShares" WHERE "Email" = $1 ORDER BY "Id" DESC LIMIT 1`, [email])).rows[0] as { Id: number }).Id;
      await share(TEST_USER_2.id, ASKED);
      const name = ((await query(`SELECT "Name" FROM "Users" WHERE "Id" = $1`, [TEST_USER_2.id])).rows[0] as { Name: string | null }).Name;
      expect(await getFirstMemberRequestAsker(await id(ASKED))).toEqual({ name });
      // An admin's own waiting share asks nobody.
      const adminTree = await resolveDefaultTree(TEST_USER.id);
      await share(TEST_USER.id, `own${DOMAIN}`, adminTree);
      expect(await getFirstMemberRequestAsker(await id(`own${DOMAIN}`))).toBeNull();
      // Once invited, it is no longer a request.
      await INVITE(createRequest('/api/members', { method: 'POST', body: { email: ASKED, role: 'member' } }));
      expect(await getFirstMemberRequestAsker(await id(ASKED))).toBeNull();
    });

    it('pings the webhook once when a member shares with an address that can\'t sign in (#498)', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      vi.stubEnv('ADMIN_NOTIFY_URL', 'https://ntfy.sh/heirloom-test');
      try {
        await createShareService({ email: `kim${DOMAIN}`, permission: 'view', treeId, currentUserId: TEST_USER_2.id });
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(String((fetchMock.mock.calls[0] as [URL, RequestInit])[1].body)).toMatch(/^1 new request from .+ on Heirloom$/);
        expect(String((fetchMock.mock.calls[0] as [URL, RequestInit])[1].body)).not.toContain('kim');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('refuses the list and decline to a non-admin, and /me counts nothing for them', async () => {
      await share(TEST_USER_2.id, ASKED);
      as(memberCaller);
      expect((await REQUESTS()).status).toBe(403);
      expect((await decline(ASKED)).status).toBe(403);
      expect(await me()).toEqual({ isAdmin: false, requests: 0 });
      const left = await query(`SELECT 1 FROM "PendingShares" WHERE "Email" = $1`, [ASKED]);
      expect(left.rows).toHaveLength(1);
    });
  });

  describe('per-person media limits (#292, #288)', () => {
    const KEY = 'media_default_limit_bytes';
    let saved: string | null = null;
    beforeAll(async () => {
      saved = ((await query(`SELECT "Value" FROM "MembershipMeta" WHERE "Key" = $1`, [KEY])).rows[0] as { Value: string } | undefined)?.Value ?? null;
    });
    afterAll(async () => {
      if (saved === null) await query(`DELETE FROM "MembershipMeta" WHERE "Key" = $1`, [KEY]);
      else await query(`UPDATE "MembershipMeta" SET "Value" = $2 WHERE "Key" = $1`, [KEY, saved]);
    });
    const patchLimit = (id: number, mediaLimit: unknown) =>
      PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { mediaLimit } }), { params: Promise.resolve({ id: String(id) }) });

    it('widens an older instance\'s admin log action list at startup', async () => {
      await query(`ALTER TABLE "MemberLog" DROP CONSTRAINT "MemberLog_Action_check"`);
      await query(`ALTER TABLE "MemberLog" ADD CONSTRAINT "MemberLog_Action_check" CHECK ("Action" IN ('invited', 'seeded')) NOT VALID`);
      await initializeMembershipSchema(exec);
      const def = (await query(`SELECT pg_get_constraintdef(oid) AS "d" FROM pg_constraint WHERE conname = 'MemberLog_Action_check'`)).rows[0] as { d: string };
      expect(def.d).toContain('default_limit_changed');
      expect(def.d).toContain('role_changed');
    });

    it('sets their own limit, no limit, then the default again, and logs each change with what it was', async () => {
      const id = await addActive(TEST_USER_2, 'member');
      const res = await patchLimit(id, { mode: 'own', bytes: 1024 * 1024 * 1024 });
      expect(res.status).toBe(200);
      expect((await parseResponse<{ member: { MediaLimitBytes: number; MediaUnlimited: boolean } }>(res)).member)
        .toMatchObject({ MediaLimitBytes: 1024 * 1024 * 1024, MediaUnlimited: false });
      expect((await patchLimit(id, { mode: 'none' })).status).toBe(200);
      expect((await patchLimit(id, { mode: 'default' })).status).toBe(200);

      const rows = (await query(`SELECT "Action", "Detail" FROM "MemberLog" WHERE "MemberId" = $1 ORDER BY "Id"`, [id])).rows as
        { Action: string; Detail: { from: { mode: string; bytes: number | null }; to: { mode: string; bytes: number | null } } }[];
      expect(rows.map((r) => r.Action)).toEqual(['limit_changed', 'limit_changed', 'limit_changed']);
      expect(rows[0].Detail).toMatchObject({ from: { mode: 'default' }, to: { mode: 'own', bytes: 1024 * 1024 * 1024 } });
      expect(rows[1].Detail).toMatchObject({ from: { mode: 'own', bytes: 1024 * 1024 * 1024 }, to: { mode: 'none', bytes: null } });
      expect(rows[2].Detail).toMatchObject({ from: { mode: 'none' }, to: { mode: 'default' } });
      // The list carries the limit as a number.
      const list = await parseResponse<{ members: { Id: number; MediaLimitBytes: number | null; MediaUnlimited: boolean }[] }>(await LIST());
      expect(list.members.find((m) => m.Id === id)).toMatchObject({ MediaLimitBytes: null, MediaUnlimited: false });
    });

    it('rejects a bad limit and refuses a non-admin', async () => {
      const id = await addActive(TEST_USER_2, 'member');
      expect((await patchLimit(id, { mode: 'own' })).status).toBe(400);
      expect((await patchLimit(id, { mode: 'own', bytes: -5 })).status).toBe(400);
      expect((await patchLimit(id, { mode: 'some' })).status).toBe(400);
      expect((await patchLimit(id, 'own')).status).toBe(400);
      expect((await PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { role: 'admin', mediaLimit: { mode: 'none' } } }),
        { params: Promise.resolve({ id: String(id) }) })).status).toBe(400);
      as(memberCaller);
      expect((await patchLimit(id, { mode: 'none' })).status).toBe(403);
      expect((await STORAGE()).status).toBe(403);
    });

    it('changes the default, which the overview and the upload check both read', async () => {
      const put = await STORAGE_PUT(createRequest('/api/members/storage', { method: 'PUT', body: { defaultLimitBytes: 2000 } }));
      expect(put.status).toBe(200);
      const overview = await parseResponse<{ defaultLimitBytes: number; defaultSaved: boolean; totalBytes: number }>(await STORAGE());
      expect(overview).toMatchObject({ defaultLimitBytes: 2000, defaultSaved: true });
      const entry = (await parseResponse<{ entries: { Action: string; Detail: { to: { bytes: number } } }[] }>(await LOG(createRequest('/api/members/log')))).entries[0];
      expect(entry).toMatchObject({ Action: 'default_limit_changed', Detail: { to: { bytes: 2000 } } });

      // TEST_USER has no own limit, so the saved default applies to their trees.
      const treeId = await resolveDefaultTree(TEST_USER.id);
      expect(await getOwnerQuota(treeId)).toMatchObject({ ownerId: TEST_USER.id, limitBytes: 2000 });
      const me = (await memberRow(TEST_USER.email))!.Id;
      await patchLimit(me, { mode: 'none' });
      expect(await getOwnerQuota(treeId)).toMatchObject({ limitBytes: null });
      await patchLimit(me, { mode: 'own', bytes: 3000 });
      expect(await getOwnerQuota(treeId)).toMatchObject({ limitBytes: 3000 });
      expect((await STORAGE_PUT(createRequest('/api/members/storage', { method: 'PUT', body: { defaultLimitBytes: 'lots' } }))).status).toBe(400);
    });
  });

  describe('sign-in admission', () => {
    const profile = (email: string, sub: string, verified = true) => ({
      signIn: { provider: 'google', subject: sub }, email, emailVerified: verified, name: 'Anna', image: null,
    });

    it('turns a verified invitation into an active membership bound to the account', async () => {
      const email = `anna${DOMAIN}`;
      await INVITE(createRequest('/api/members', { method: 'POST', body: { email } }));
      expect(await admitSignIn(profile(email, 'g-anna', false))).toBe(false);
      expect(await memberRow(email)).toMatchObject({ Status: 'invited', UserId: null });

      expect(await admitSignIn(profile(email.toUpperCase(), 'g-anna'))).toBe(true);
      const row = await memberRow(email);
      expect(row).toMatchObject({ Status: 'active' });
      expect(row!.UserId).not.toBeNull();
      // Bound to the user, who signs in with this Google account (ADR 0061).
      const method = await query(`SELECT "UserId" FROM "SignInMethods" WHERE "Provider" = 'google' AND "Subject" = 'g-anna'`);
      expect((method.rows[0] as { UserId: number }).UserId).toBe(row!.UserId);
      const accepted = await query(`SELECT "ActorId" FROM "MemberLog" WHERE "Action" = 'accepted' AND "MemberId" = $1`, [row!.Id]);
      expect((accepted.rows[0] as { ActorId: number }).ActorId).toBe(row!.UserId);

      // From now on it's the Google account that matters, not the address.
      expect(await admitSignIn(profile(email, 'g-someone-else'))).toBe(false);
      expect(await admitSignIn(profile(`changed${DOMAIN}`, 'g-anna'))).toBe(true);
    });

    it('refuses an address with no row once the instance has members', async () => {
      expect(await admitSignIn(profile(`stranger${DOMAIN}`, 'g-stranger'))).toBe(false);
    });

    it('refuses a revoked member at sign-in', async () => {
      await query(
        `INSERT INTO "Members" ("Email", "UserId", "GoogleId", "Role", "Status", "Origin") VALUES ($1, $2, $3, 'member', 'revoked', 'invite')`,
        [TEST_USER_2.email, TEST_USER_2.id, TEST_USER_2.googleId],
      );
      expect(await admitSignIn(profile(TEST_USER_2.email, TEST_USER_2.googleId))).toBe(false);
    });

    it('stops a revoked member with a live session at the next API call', async () => {
      const real = await vi.importActual<typeof import('@/lib/auth/get-user-from-request')>('@/lib/auth/get-user-from-request');
      const id = await addActive(TEST_USER_2, 'member');
      vi.mocked(auth).mockResolvedValue({
        user: { email: TEST_USER_2.email, name: TEST_USER_2.name, authProvider: 'google', authSubject: TEST_USER_2.googleId, dbUserId: TEST_USER_2.id },
        expires: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      } as never);
      expect((await real.getUserFromRequest())?.id).toBe(TEST_USER_2.id);

      await PATCH(createRequest(`/api/members/${id}`, { method: 'PATCH', body: { status: 'revoked' } }), { params: Promise.resolve({ id: String(id) }) });
      expect(await real.getUserFromRequest()).toBeNull();

      // A token naming another account's user id doesn't borrow that membership.
      vi.mocked(auth).mockResolvedValue({
        user: { email: TEST_USER.email, name: 'x', authProvider: 'google', authSubject: 'g-forged', dbUserId: TEST_USER.id },
        expires: new Date(Date.now() + 86_400_000).toISOString(),
      } as never);
      expect(await real.getUserFromRequest()).toBeNull();
    });
  });

  describe('sign-in methods (ADR 0061)', () => {
    it('lets a person in with any sign-in method of their user, and only while the method is theirs', async () => {
      const real = await vi.importActual<typeof import('@/lib/auth/get-user-from-request')>('@/lib/auth/get-user-from-request');
      await addActive(TEST_USER_2, 'member');
      // A second method of the same user (as a Microsoft sign-in will add).
      await query(`INSERT INTO "SignInMethods" ("UserId", "Provider", "Subject") VALUES ($1, 'microsoft-entra-id', 'ms-other')`, [TEST_USER_2.id]);
      try {
        expect(await admitSignIn({ signIn: { provider: 'microsoft-entra-id', subject: 'ms-other' }, email: 'whatever@example.com', emailVerified: false, name: null, image: null })).toBe(true);
        vi.mocked(auth).mockResolvedValue({
          user: { email: TEST_USER_2.email, name: 'x', authProvider: 'microsoft-entra-id', authSubject: 'ms-other', dbUserId: TEST_USER_2.id },
          expires: new Date(Date.now() + 86_400_000).toISOString(),
        } as never);
        expect((await real.getUserFromRequest())?.id).toBe(TEST_USER_2.id);
        // Remove the method: the session it started stops at the next call.
        await query(`DELETE FROM "SignInMethods" WHERE "Provider" = 'microsoft-entra-id' AND "Subject" = 'ms-other'`);
        expect(await real.getUserFromRequest()).toBeNull();
      } finally {
        await query(`DELETE FROM "SignInMethods" WHERE "Provider" = 'microsoft-entra-id' AND "Subject" = 'ms-other'`);
      }
    });

    it('keeps a session token minted before ADR 0061 working through its Google id', async () => {
      const { authConfig } = await import('@/auth.config');
      const session = await authConfig.callbacks.session({
        session: { user: { email: TEST_USER_2.email }, expires: '' },
        token: { googleId: TEST_USER_2.googleId, email: TEST_USER_2.email, userId: TEST_USER_2.id },
      } as never) as unknown as { user: Record<string, unknown> };
      expect(session.user).toMatchObject({ authProvider: 'google', authSubject: TEST_USER_2.googleId, dbUserId: TEST_USER_2.id });
    });

    it('replaces the older Members rule that needed a Google account, once', async () => {
      const def = async () => ((await query(
        `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = '"Members"'::regclass AND conname = 'members_bound'`,
      )).rows[0] as { d: string }).d;
      // An instance made before v79.
      await query(`ALTER TABLE "Members" DROP CONSTRAINT "members_bound"`);
      await query(`ALTER TABLE "Members" ADD CONSTRAINT "members_bound" CHECK (
        ("Status" = 'invited' AND "UserId" IS NULL AND "GoogleId" IS NULL)
        OR ("Status" <> 'invited' AND "UserId" IS NOT NULL AND "GoogleId" IS NOT NULL)) NOT VALID`);
      expect(await def()).toContain('GoogleId');
      await initializeMembershipSchema(exec);
      expect(await def()).not.toContain('GoogleId');
      // A member bound to a user with no Google account is allowed now.
      const id = await addActive(TEST_USER_2, 'member');
      await query(`UPDATE "Members" SET "GoogleId" = NULL WHERE "Id" = $1`, [id]);
      await initializeMembershipSchema(exec);
      expect(await def()).not.toContain('GoogleId');
    });
  });

  describe('whole-table rules', () => {
    it('stays open for development only while the table is empty and no bootstrap is set', async () => {
      if (!(await tableIsOurs())) return;
      await cleanup();
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', '');
      expect(await admitSignIn({ signIn: { provider: 'google', subject: 'g-dev' }, email: `dev${DOMAIN}`, emailVerified: true, name: null, image: null })).toBe(true);
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', `boss${DOMAIN}`);
      expect(await admitSignIn({ signIn: { provider: 'google', subject: 'g-dev' }, email: `dev${DOMAIN}`, emailVerified: true, name: null, image: null })).toBe(false);
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', '');
      vi.stubEnv('NODE_ENV', 'production');
      expect(await admitSignIn({ signIn: { provider: 'google', subject: 'g-dev' }, email: `dev${DOMAIN}`, emailVerified: true, name: null, image: null })).toBe(false);
    });

    it('bootstraps an admin on an empty instance, and only then', async () => {
      if (!(await tableIsOurs())) return;
      await cleanup();
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', ` Boss${DOMAIN} `);
      await reconcileMembership(exec);
      expect(await memberRow(`boss${DOMAIN}`)).toMatchObject({ Role: 'admin', Status: 'invited' });

      // An admin exists (even invited): the variable does nothing.
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', `second${DOMAIN}`);
      await reconcileMembership(exec);
      expect(await memberRow(`second${DOMAIN}`)).toBeUndefined();
    });

    it('promotes and restores an existing row when no admin is left', async () => {
      if (!(await tableIsOurs())) return;
      await cleanup();
      await query(
        `INSERT INTO "Members" ("Email", "UserId", "GoogleId", "Role", "Status", "Origin") VALUES ($1, $2, $3, 'member', 'revoked', 'invite')`,
        [TEST_USER.email, TEST_USER.id, TEST_USER.googleId],
      );
      vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', TEST_USER.email);
      await reconcileMembership(exec);
      expect(await memberRow(TEST_USER.email)).toMatchObject({ Role: 'admin', Status: 'active' });
    });

    it('seeds AUTH_ALLOWED_EMAILS once, then ignores it', async () => {
      if (!(await tableIsOurs())) return;
      await cleanup();
      const meta = await query(`SELECT "Value" FROM "MembershipMeta" WHERE "Key" = 'allowlist_seeded'`);
      await query(`DELETE FROM "MembershipMeta" WHERE "Key" = 'allowlist_seeded'`);
      try {
        vi.stubEnv('AUTH_BOOTSTRAP_EMAIL', '');
        vi.stubEnv('AUTH_ALLOWED_EMAILS', `${TEST_USER_2.email}, New${DOMAIN}`);
        await reconcileMembership(exec);
        expect(await memberRow(TEST_USER_2.email)).toMatchObject({ Status: 'active', Role: 'member', UserId: TEST_USER_2.id });
        expect(await memberRow(`new${DOMAIN}`)).toMatchObject({ Status: 'invited', Role: 'member' });

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubEnv('AUTH_ALLOWED_EMAILS', `later${DOMAIN}`);
        await reconcileMembership(exec);
        expect(await memberRow(`later${DOMAIN}`)).toBeUndefined();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
      } finally {
        await query(`DELETE FROM "MemberLog" WHERE "Action" = 'seeded'`);
        await query(`DELETE FROM "MembershipMeta" WHERE "Key" = 'allowlist_seeded'`);
        if (meta.rows.length > 0) {
          await query(`INSERT INTO "MembershipMeta" ("Key", "Value") VALUES ('allowlist_seeded', $1)`, [(meta.rows[0] as { Value: string }).Value]);
        }
      }
    });
  });
});
