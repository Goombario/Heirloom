import { query } from '@/lib/db/connection';
import type { Queryable } from './audit-capture';
import { DEFAULT_MEDIA_LIMIT_KEY } from './media-quota';

/**
 * The one home for "Members" / "MemberLog" SQL (hosted membership, ADR 0029). Hosted
 * only: the tables exist only where `connection.ts` creates them, never in the
 * static/PGlite build or DESKTOP_MODE. Writes take the transaction's executor,
 * because every change to a row is logged and re-checks the last-admin rule in the
 * same transaction (`lib/services/members.ts`).
 */

export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'invited' | 'active' | 'revoked';
type MemberOrigin = 'invite' | 'bootstrap' | 'seed';
export type MemberLogAction =
    | 'invited' | 'accepted' | 'cancelled' | 'role_changed' | 'revoked' | 'restored' | 'bootstrap' | 'seeded'
    | 'limit_changed' | 'default_limit_changed';

/** A person's media limit as the Storage tab sets it (#292): the default, their own, or none. */
export type MediaLimitMode = 'default' | 'own' | 'none';

/** One side of a limit change in the admin log; `bytes` is the size that applied then. */
export interface MediaLimitSetting {
    mode: MediaLimitMode;
    bytes: number | null;
}

/** What the admin log keeps about a limit change. */
export interface MediaLimitLogDetail {
    from: MediaLimitSetting;
    to: MediaLimitSetting;
    /** A default change: how many people use the default. */
    onDefault?: number;
}

export interface MemberRow {
    Id: number;
    Email: string;
    UserId: number | null;
    /** Written by versions before ADR 0061; no longer read or written. */
    GoogleId: string | null;
    Role: MemberRole;
    Status: MemberStatus;
    Origin: MemberOrigin;
    InvitedBy: number | null;
    CreatedAt: string;
    UpdatedAt: string;
    ActivatedAt: string | null;
    LastSignInAt: string | null;
    RevokedAt: string | null;
    /** Their own media limit (#292), or null for the default. */
    MediaLimitBytes: number | null;
    /** No media limit at all. */
    MediaUnlimited: boolean;
}

/** A row for the Members page: the person's name, who invited them, what trees they reach. */
export interface MemberListRow extends MemberRow {
    /** Media bytes in the trees this person owns (#70). Shared trees count toward their owner only. */
    StorageBytes: number;
    Name: string | null;
    InvitedByName: string | null;
    InvitedByEmail: string | null;
    TreesOwned: number;
    TreesEdit: number;
    TreesContribute: number;
    TreesView: number;
}

export interface MemberLogRow {
    Id: number;
    Action: MemberLogAction;
    MemberId: number | null;
    Email: string | null;
    Role: MemberRole | null;
    Count: number | null;
    ActorId: number | null;
    ActorName: string | null;
    ActorEmail: string | null;
    Detail: MediaLimitLogDetail | null;
    CreatedAt: string;
}

/** `m.*` with the BIGINT limit read as a number (pg returns BIGINT as text). */
const MEMBER_COLUMNS = `m.*, m."MediaLimitBytes"::float8 AS "MediaLimitBytes"`;

const run = (exec?: Queryable): Queryable => exec ?? { query: (sql, params) => query(sql, params) };

/**
 * The per-request check (ADR 0029, ADR 0061): the status and role of the row bound
 * to this user, and whether the table has any row at all (an empty table is what
 * keeps development open). One indexed lookup, no cache.
 *
 * With `signIn`, the row counts only while that sign-in method still belongs to
 * the user: a session's user id and its sign-in method must agree, so a token
 * naming another user's id borrows nothing, and a method removed from a user ends
 * the sessions it started.
 */
export async function getMemberAccess(userId: number, signIn?: { provider: string; subject: string }): Promise<{
    status: MemberStatus | null;
    role: MemberRole | null;
    anyMembers: boolean;
}> {
    const result = await query(
        signIn
            ? `SELECT m."Status" AS "status", m."Role" AS "role",
                      EXISTS (SELECT 1 FROM "Members") AS "anyMembers"
               FROM (SELECT 1) one
               LEFT JOIN "Members" m ON m."UserId" = $1
                AND EXISTS (SELECT 1 FROM "SignInMethods" s
                             WHERE s."UserId" = $1 AND s."Provider" = $2 AND s."Subject" = $3)`
            : `SELECT m."Status" AS "status", m."Role" AS "role",
                      EXISTS (SELECT 1 FROM "Members") AS "anyMembers"
               FROM (SELECT 1) one
               LEFT JOIN "Members" m ON m."UserId" = $1`,
        signIn ? [userId, signIn.provider, signIn.subject] : [userId],
    );
    const row = result.rows[0] as { status: MemberStatus | null; role: MemberRole | null; anyMembers: boolean };
    return { status: row.status ?? null, role: row.role ?? null, anyMembers: row.anyMembers === true };
}

export async function hasAnyMembers(): Promise<boolean> {
    const result = await query(`SELECT EXISTS (SELECT 1 FROM "Members") AS "any"`, []);
    return (result.rows[0] as { any: boolean }).any === true;
}

/** The row bound to this user (one at most: `idx_members_user`). */
export async function getMemberByUserId(userId: number, exec?: Queryable): Promise<MemberRow | null> {
    const result = await run(exec).query(`SELECT ${MEMBER_COLUMNS} FROM "Members" m WHERE m."UserId" = $1`, [userId]);
    return (result.rows[0] as MemberRow | undefined) ?? null;
}

export async function getMemberByEmail(email: string, exec?: Queryable): Promise<MemberRow | null> {
    const result = await run(exec).query(`SELECT ${MEMBER_COLUMNS} FROM "Members" m WHERE m."Email" = $1`, [email]);
    return (result.rows[0] as MemberRow | undefined) ?? null;
}

/** Locks the row for the rest of the transaction. */
export async function getMemberForUpdate(id: number, exec: Queryable): Promise<MemberRow | null> {
    const result = await exec.query(`SELECT ${MEMBER_COLUMNS} FROM "Members" m WHERE m."Id" = $1 FOR UPDATE`, [id]);
    return (result.rows[0] as MemberRow | undefined) ?? null;
}

/**
 * Serialises every membership change, so two admins demoting each other at once
 * can't both pass the last-admin count. Transaction-scoped.
 */
export async function lockMembership(exec: Queryable): Promise<void> {
    await exec.query(`SELECT pg_advisory_xact_lock(hashtext('genealogy_membership'))`, []);
}

export async function isActiveAdmin(userId: number, exec: Queryable): Promise<boolean> {
    const result = await exec.query(
        `SELECT 1 FROM "Members"
         WHERE "UserId" = $1 AND "Status" = 'active' AND "Role" = 'admin'`,
        [userId],
    );
    return result.rows.length > 0;
}

export async function countActiveAdmins(exec: Queryable): Promise<number> {
    const result = await exec.query(
        `SELECT COUNT(*)::int AS "n" FROM "Members" WHERE "Role" = 'admin' AND "Status" = 'active'`,
        [],
    );
    return (result.rows[0] as { n: number }).n;
}

export async function insertInvitation(
    input: { email: string; role: MemberRole; invitedBy: number },
    exec: Queryable,
): Promise<MemberRow | null> {
    const result = await exec.query(
        `INSERT INTO "Members" ("Email", "Role", "Status", "Origin", "InvitedBy")
         VALUES ($1, $2, 'invited', 'invite', $3)
         ON CONFLICT ("Email") DO NOTHING
         RETURNING *, "MediaLimitBytes"::float8 AS "MediaLimitBytes"`,
        [input.email, input.role, input.invitedBy],
    );
    return (result.rows[0] as MemberRow | undefined) ?? null;
}

export async function updateMemberRole(id: number, role: MemberRole, exec: Queryable): Promise<MemberRow> {
    const result = await exec.query(
        `UPDATE "Members" SET "Role" = $2, "UpdatedAt" = CURRENT_TIMESTAMP WHERE "Id" = $1 RETURNING *, "MediaLimitBytes"::float8 AS "MediaLimitBytes"`,
        [id, role],
    );
    return result.rows[0] as MemberRow;
}

/** Revoke (active → revoked) or restore (revoked → active). Bound rows only. */
export async function updateMemberStatus(id: number, status: 'active' | 'revoked', exec: Queryable): Promise<MemberRow> {
    const result = await exec.query(
        `UPDATE "Members"
            SET "Status" = $2,
                "RevokedAt" = CASE WHEN $2 = 'revoked' THEN CURRENT_TIMESTAMP ELSE NULL END,
                "UpdatedAt" = CURRENT_TIMESTAMP
          WHERE "Id" = $1 AND "UserId" IS NOT NULL
          RETURNING *, "MediaLimitBytes"::float8 AS "MediaLimitBytes"`,
        [id, status],
    );
    return result.rows[0] as MemberRow;
}

/** Cancel an invitation that was never used: the row goes, its log line stays. */
export async function deleteInvitation(id: number, exec: Queryable): Promise<boolean> {
    const result = await exec.query(`DELETE FROM "Members" WHERE "Id" = $1 AND "Status" = 'invited'`, [id]);
    return (result.rowCount ?? 0) > 0;
}

/**
 * Bind an invitation to the user signing in, and make it active. Matched by email
 * this once; from then on by the user, whichever of their sign-in methods they use
 * (ADR 0029, ADR 0061).
 */
export async function activateInvitation(
    id: number,
    user: { userId: number },
    exec: Queryable,
): Promise<MemberRow | null> {
    const result = await exec.query(
        `UPDATE "Members"
            SET "UserId" = $2, "Status" = 'active',
                "ActivatedAt" = CURRENT_TIMESTAMP, "LastSignInAt" = CURRENT_TIMESTAMP,
                "UpdatedAt" = CURRENT_TIMESTAMP
          WHERE "Id" = $1 AND "Status" = 'invited'
          RETURNING *, "MediaLimitBytes"::float8 AS "MediaLimitBytes"`,
        [id, user.userId],
    );
    return (result.rows[0] as MemberRow | undefined) ?? null;
}

export async function touchMemberSignIn(id: number): Promise<void> {
    await query(`UPDATE "Members" SET "LastSignInAt" = CURRENT_TIMESTAMP WHERE "Id" = $1`, [id]);
}

export async function insertMemberLog(
    entry: {
        action: MemberLogAction; memberId: number | null; email: string | null; role?: MemberRole | null; actorId: number | null;
        detail?: MediaLimitLogDetail | null;
    },
    exec: Queryable,
): Promise<void> {
    await exec.query(
        `INSERT INTO "MemberLog" ("Action", "MemberId", "Email", "Role", "ActorId", "Detail") VALUES ($1, $2, $3, $4, $5, $6)`,
        [entry.action, entry.memberId, entry.email, entry.role ?? null, entry.actorId, entry.detail ? JSON.stringify(entry.detail) : null],
    );
}

/** Set one person's media limit (#292): `bytes` null with `unlimited` false is the default. */
export async function updateMemberMediaLimit(
    id: number,
    limit: { bytes: number | null; unlimited: boolean },
    exec: Queryable,
): Promise<MemberRow> {
    const result = await exec.query(
        `UPDATE "Members" m
            SET "MediaLimitBytes" = $2, "MediaUnlimited" = $3, "UpdatedAt" = CURRENT_TIMESTAMP
          WHERE m."Id" = $1
          RETURNING ${MEMBER_COLUMNS}`,
        [id, limit.unlimited ? null : limit.bytes, limit.unlimited],
    );
    return result.rows[0] as MemberRow;
}

/** How many people take the default limit: members without their own limit or No limit. */
export async function countMembersOnDefaultLimit(exec: Queryable): Promise<number> {
    const result = await exec.query(
        `SELECT COUNT(*)::int AS "n" FROM "Members"
          WHERE "MediaLimitBytes" IS NULL AND NOT "MediaUnlimited" AND "Status" <> 'revoked'`,
        [],
    );
    return (result.rows[0] as { n: number }).n;
}

/** Save the default per-person media limit an admin chose. */
export async function saveDefaultMediaLimit(bytes: number, exec: Queryable): Promise<void> {
    await exec.query(
        `INSERT INTO "MembershipMeta" ("Key", "Value") VALUES ($1, $2)
         ON CONFLICT ("Key") DO UPDATE SET "Value" = EXCLUDED."Value"`,
        [DEFAULT_MEDIA_LIMIT_KEY, String(bytes)],
    );
}

/** Media on this server: every stored byte, and how many trees hold it. */
export async function getServerMediaTotals(): Promise<{ bytes: number; trees: number }> {
    const result = await query(
        `SELECT (SELECT COALESCE(SUM("FileSize"), 0) FROM "Media")::float8 AS "bytes",
                (SELECT COUNT(*) FROM "Trees")::int AS "trees"`,
        [],
    );
    const row = result.rows[0] as { bytes: number; trees: number };
    return { bytes: Number(row.bytes) || 0, trees: row.trees };
}

/** Every row, with what each person reaches through tree ownership and sharing, and the media bytes of the trees they own. */
export async function listMembers(): Promise<MemberListRow[]> {
    const result = await query(
        `SELECT ${MEMBER_COLUMNS}, u."Name" AS "Name",
                inv."Name" AS "InvitedByName", inv."Email" AS "InvitedByEmail",
                COALESCE(owned.n, 0)::int AS "TreesOwned",
                COALESCE(sh.edit, 0)::int AS "TreesEdit",
                COALESCE(sh.contribute, 0)::int AS "TreesContribute",
                COALESCE(sh.view, 0)::int AS "TreesView",
                COALESCE(st.bytes, 0)::float8 AS "StorageBytes"
         FROM "Members" m
         LEFT JOIN "Users" u ON u."Id" = m."UserId"
         LEFT JOIN "Users" inv ON inv."Id" = m."InvitedBy"
         LEFT JOIN (SELECT "OwnerId", COUNT(*) AS n FROM "Trees" GROUP BY "OwnerId") owned
                ON owned."OwnerId" = m."UserId"
         LEFT JOIN (
             SELECT "SharedWithId",
                    COUNT(*) FILTER (WHERE "Permission" = 'edit') AS edit,
                    COUNT(*) FILTER (WHERE "Permission" = 'contribute') AS contribute,
                    COUNT(*) FILTER (WHERE "Permission" = 'view') AS view
             FROM "TreeSharing" GROUP BY "SharedWithId"
         ) sh ON sh."SharedWithId" = m."UserId"
         LEFT JOIN (
             SELECT t."OwnerId", SUM(md."FileSize") AS bytes
             FROM "Media" md JOIN "Trees" t ON t."Id" = md."TreeId"
             GROUP BY t."OwnerId"
         ) st ON st."OwnerId" = m."UserId"
         ORDER BY m."Id" ASC`,
        [],
    );
    return result.rows as MemberListRow[];
}

export async function getMemberLog(limit: number, offset: number): Promise<{ entries: MemberLogRow[]; count: number }> {
    const [rows, total] = await Promise.all([
        query(
            `SELECT l.*, u."Name" AS "ActorName", u."Email" AS "ActorEmail"
             FROM "MemberLog" l
             LEFT JOIN "Users" u ON u."Id" = l."ActorId"
             ORDER BY l."CreatedAt" DESC, l."Id" DESC
             LIMIT $1 OFFSET $2`,
            [limit, offset],
        ),
        query(`SELECT COUNT(*)::int AS "n" FROM "MemberLog"`, []),
    ]);
    return { entries: rows.rows as MemberLogRow[], count: (total.rows[0] as { n: number }).n };
}

/**
 * Whether an address can use a share yet: a `Users` row with that email bound to an
 * active membership. For the Share tree warning; says nothing else about the row.
 */
export async function isEmailActiveMember(email: string): Promise<boolean> {
    const result = await query(
        `SELECT 1 FROM "Users" u
         JOIN "Members" m ON m."UserId" = u."Id" AND m."Status" = 'active'
         WHERE lower(u."Email") = $1
         LIMIT 1`,
        [email],
    );
    return result.rows.length > 0;
}

// ── Requests from members (#494) ────────────────────────────────────────────
//
// A request is no row of its own (a patch release adds no table, ADR 0057): it is a
// waiting share (`PendingShares`) that an active member made to an address with no
// `Members` row. Inviting the address ends the request (the share then waits for
// their first sign-in, as before); declining deletes those waiting shares.

/** Which waiting shares are requests; `$1` is the admin looking, whose own shares aren't asks. */
const REQUEST_WHERE = `
    NOT EXISTS (SELECT 1 FROM "Members" mm WHERE mm."Email" = ps."Email")
    AND EXISTS (SELECT 1 FROM "Members" om WHERE om."UserId" = ps."OwnerId" AND om."Status" = 'active')
    AND ps."OwnerId" <> $1`;

/** One waiting share that asks for an address, with who asked and for which tree. */
export interface MemberRequestRow {
    PendingId: number;
    Email: string;
    TreeId: number;
    TreeName: string | null;
    Permission: 'view' | 'contribute' | 'edit';
    CreatedAt: string;
    OwnerId: number;
    OwnerName: string | null;
    OwnerEmail: string | null;
}

/** Every request, oldest address first; an address asked for twice gives two rows. */
export async function listMemberRequests(adminId: number): Promise<MemberRequestRow[]> {
    const result = await query(
        `SELECT ps."Id" AS "PendingId", ps."Email", ps."TreeId", t."Name" AS "TreeName", ps."Permission",
                ps."CreatedAt", ps."OwnerId", u."Name" AS "OwnerName", u."Email" AS "OwnerEmail"
         FROM "PendingShares" ps
         LEFT JOIN "Trees" t ON t."Id" = ps."TreeId"
         LEFT JOIN "Users" u ON u."Id" = ps."OwnerId"
         WHERE ${REQUEST_WHERE}
         ORDER BY ps."CreatedAt" ASC, ps."Id" ASC`,
        [adminId],
    );
    return result.rows as MemberRequestRow[];
}

/** How many addresses are asked for: the count by the admin's avatar and Admin menu row. */
export async function countMemberRequests(adminId: number): Promise<number> {
    const result = await query(
        `SELECT COUNT(DISTINCT ps."Email")::int AS "n" FROM "PendingShares" ps WHERE ${REQUEST_WHERE}`,
        [adminId],
    );
    return (result.rows[0] as { n: number }).n;
}

/** Decline: delete the waiting shares that ask for this address. Returns how many went. */
export async function deleteMemberRequests(adminId: number, email: string, exec: Queryable): Promise<number> {
    const result = await exec.query(
        `DELETE FROM "PendingShares" ps WHERE ps."Email" = $2 AND ${REQUEST_WHERE}`,
        [adminId, email],
    );
    return result.rowCount ?? 0;
}

/** The membership status of each address that has a row, for the sharer's waiting shares. */
export async function getMemberStatusesByEmail(emails: string[]): Promise<Map<string, MemberStatus>> {
    if (emails.length === 0) return new Map();
    const result = await query(`SELECT "Email", "Status" FROM "Members" WHERE "Email" = ANY($1::text[])`, [emails]);
    return new Map((result.rows as { Email: string; Status: MemberStatus }[]).map((r) => [r.Email, r.Status]));
}

/**
 * The asking member's name when this waiting share is the first request for its
 * address (#498), else null: the share must be an active, non-admin member's, the
 * address must have no member row, and no other such share may already ask for it.
 * An admin's own waiting shares ask nobody.
 */
export async function getFirstMemberRequestAsker(pendingId: number): Promise<{ name: string | null } | null> {
    const result = await query(
        `SELECT u."Name" AS "name"
         FROM "PendingShares" ps
         JOIN "Users" u ON u."Id" = ps."OwnerId"
         JOIN "Members" om ON om."UserId" = ps."OwnerId" AND om."Status" = 'active' AND om."Role" <> 'admin'
         WHERE ps."Id" = $1
           AND NOT EXISTS (SELECT 1 FROM "Members" mm WHERE mm."Email" = ps."Email")
           AND NOT EXISTS (
               SELECT 1 FROM "PendingShares" other
               JOIN "Members" oo ON oo."UserId" = other."OwnerId" AND oo."Status" = 'active' AND oo."Role" <> 'admin'
               WHERE other."Email" = ps."Email" AND other."Id" <> ps."Id"
           )`,
        [pendingId],
    );
    const row = result.rows[0] as { name: string | null } | undefined;
    return row ? { name: row.name } : null;
}
