import { query } from '@/lib/db/connection';
import type { Queryable } from './audit-capture';

/**
 * The per-person media limit's reads (#292, ADR 0055). The limit lives on the
 * hosted "Members" row and the default in "MembershipMeta", tables that exist only
 * where `connection.ts` creates them. The PGlite engine (the static build, and the
 * integration suite on it) never has them, so every read here first asks whether
 * they exist and falls back to the starting default when they don't.
 */

/** "MembershipMeta" key for the default an admin saved on the Storage tab. */
export const DEFAULT_MEDIA_LIMIT_KEY = 'media_default_limit_bytes';

const run = (exec?: Queryable): Queryable => exec ?? { query: (sql, params) => query(sql, params) };

// Tables are never dropped, so a yes is kept for the life of the process.
let membershipTablesSeen = false;

/** Whether this database has the hosted membership tables. */
async function hasMembershipTables(exec?: Queryable): Promise<boolean> {
    if (membershipTablesSeen) return true;
    const result = await run(exec).query(
        `SELECT to_regclass('"Members"') IS NOT NULL AND to_regclass('"MembershipMeta"') IS NOT NULL AS "ok"`,
        [],
    );
    membershipTablesSeen = (result.rows[0] as { ok: boolean }).ok === true;
    return membershipTablesSeen;
}

/** The default an admin saved, or null when none was (the starting default applies). */
export async function getStoredDefaultMediaLimit(exec?: Queryable): Promise<number | null> {
    if (!(await hasMembershipTables(exec))) return null;
    const result = await run(exec).query(`SELECT "Value" FROM "MembershipMeta" WHERE "Key" = $1`, [DEFAULT_MEDIA_LIMIT_KEY]);
    const value = Number((result.rows[0] as { Value: string } | undefined)?.Value);
    return Number.isFinite(value) && value > 0 ? value : null;
}

export interface OwnerMediaQuotaRow {
    ownerId: number;
    ownerName: string | null;
    treeName: string;
    /** Media bytes across every tree this owner owns. */
    usedBytes: number;
    /** Their own limit, or null for the default. */
    ownLimitBytes: number | null;
    unlimited: boolean;
    /** The admin-saved default, or null for the starting default. */
    storedDefaultBytes: number | null;
}

/**
 * Everything the upload check needs about the tree's owner, in one round trip: who
 * they are, this tree's name, their total over all the trees they own, and their
 * limit. Null when the tree doesn't exist.
 */
export async function getOwnerMediaQuota(treeId: number, exec?: Queryable): Promise<OwnerMediaQuotaRow | null> {
    const db = run(exec);
    const membership = await hasMembershipTables(db);
    const result = await db.query(
        membership
            ? `SELECT t."OwnerId" AS "ownerId", t."Name" AS "treeName", u."Name" AS "ownerName",
                      (SELECT COALESCE(SUM(md."FileSize"), 0) FROM "Media" md
                         JOIN "Trees" ot ON ot."Id" = md."TreeId"
                        WHERE ot."OwnerId" = t."OwnerId")::float8 AS "usedBytes",
                      m."MediaLimitBytes"::float8 AS "ownLimitBytes",
                      COALESCE(m."MediaUnlimited", false) AS "unlimited",
                      (SELECT "Value" FROM "MembershipMeta" WHERE "Key" = $2) AS "storedDefault"
                 FROM "Trees" t
                 LEFT JOIN "Users" u ON u."Id" = t."OwnerId"
                 LEFT JOIN "Members" m ON m."UserId" = t."OwnerId"
                WHERE t."Id" = $1`
            : `SELECT t."OwnerId" AS "ownerId", t."Name" AS "treeName", u."Name" AS "ownerName",
                      (SELECT COALESCE(SUM(md."FileSize"), 0) FROM "Media" md
                         JOIN "Trees" ot ON ot."Id" = md."TreeId"
                        WHERE ot."OwnerId" = t."OwnerId")::float8 AS "usedBytes",
                      NULL::float8 AS "ownLimitBytes", false AS "unlimited", NULL AS "storedDefault"
                 FROM "Trees" t
                 LEFT JOIN "Users" u ON u."Id" = t."OwnerId"
                WHERE t."Id" = $1`,
        membership ? [treeId, DEFAULT_MEDIA_LIMIT_KEY] : [treeId],
    );
    const row = result.rows[0] as {
        ownerId: number; treeName: string; ownerName: string | null;
        usedBytes: number; ownLimitBytes: number | null; unlimited: boolean; storedDefault: string | null;
    } | undefined;
    if (!row) return null;
    const stored = Number(row.storedDefault);
    return {
        ownerId: row.ownerId,
        ownerName: row.ownerName,
        treeName: row.treeName,
        usedBytes: Number(row.usedBytes) || 0,
        ownLimitBytes: row.ownLimitBytes === null ? null : Number(row.ownLimitBytes),
        unlimited: row.unlimited === true,
        storedDefaultBytes: Number.isFinite(stored) && stored > 0 ? stored : null,
    };
}

/**
 * Serialises quota checks for one owner for the rest of the transaction. The tree
 * row lock alone no longer covers it: two uploads to two of one person's trees
 * would both read the old total. Taken after the tree lock, everywhere.
 */
export async function lockOwnerMediaQuota(ownerId: number, exec: Queryable): Promise<void> {
    await exec.query(`SELECT pg_advisory_xact_lock(hashtext('genealogy_media_quota'), $1)`, [ownerId]);
}
