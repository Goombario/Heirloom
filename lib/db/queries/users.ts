import { query } from '@/lib/db/connection';

/**
 * The one home for `Users` SQL. Auth provisioning (`lib/auth/provision.ts`,
 * `lib/auth/get-user-from-request.ts`), the static build's implicit local user
 * (`lib/data/local-user.ts`), and the sharing service all read/write the table
 * through these helpers — new user statements belong here, not inline.
 */

export interface UserSummary {
    Id: number;
    Email: string;
    Name: string | null;
}

export async function getUserSummaryById(id: number): Promise<UserSummary | null> {
    const result = await query(
        'SELECT "Id", "Email", "Name" FROM "Users" WHERE "Id" = $1',
        [id]
    );
    return (result.rows[0] as UserSummary | undefined) ?? null;
}

export async function getUserSummaryByEmail(email: string): Promise<UserSummary | null> {
    const result = await query(
        'SELECT "Id", "Email", "Name" FROM "Users" WHERE "Email" = $1',
        [email]
    );
    return (result.rows[0] as UserSummary | undefined) ?? null;
}

/**
 * Users whose address matches a normalised one whatever case it was stored in
 * (Google keeps the case it was given), at most two: sharing refuses to guess
 * between two accounts that differ only in case. An exact match would send a
 * differently-cased address of an existing user to a pending share that never applies.
 */
export async function getUserSummariesByNormalizedEmail(email: string): Promise<UserSummary[]> {
    const result = await query(
        'SELECT "Id", "Email", "Name" FROM "Users" WHERE lower("Email") = $1 ORDER BY "Id" LIMIT 2',
        [email]
    );
    return result.rows as UserSummary[];
}

/**
 * One sign-in method of a user (#76, ADR 0061): the provider ('google', 'local',
 * later others) and the provider's stable id for the account. Who a person is
 * comes from "SignInMethods", never from "Users"."GoogleId".
 */
export interface SignInIdentity {
    provider: string;
    subject: string;
}

/** The user who signs in with this method, if any. */
export async function getUserSummaryBySignIn(identity: SignInIdentity): Promise<UserSummary | null> {
    const result = await query(
        `SELECT u."Id", u."Email", u."Name"
           FROM "SignInMethods" s
           JOIN "Users" u ON u."Id" = s."UserId"
          WHERE s."Provider" = $1 AND s."Subject" = $2`,
        [identity.provider, identity.subject]
    );
    return (result.rows[0] as UserSummary | undefined) ?? null;
}

/**
 * Attach a sign-in method (and refresh name/image) onto an existing user that has
 * none for this provider account yet. Callers decide whether the link is allowed.
 */
export async function linkSignInMethod(
    userId: number,
    identity: SignInIdentity,
    profile: { email: string; name: string | null; image: string | null }
): Promise<void> {
    await query(
        `WITH linked AS (
           INSERT INTO "SignInMethods" ("UserId", "Provider", "Subject", "Email", "LastUsedAt")
           VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
           RETURNING "UserId"
         )
         UPDATE "Users" SET "Name" = $5, "Image" = $6, "UpdatedAt" = CURRENT_TIMESTAMP
          WHERE "Id" IN (SELECT "UserId" FROM linked)`,
        [userId, identity.provider, identity.subject, profile.email, profile.name, profile.image]
    );
}

/** Create a user together with its first sign-in method, in one statement. */
export async function insertUser(input: {
    email: string;
    name: string | null;
    image: string | null;
    signIn: SignInIdentity;
}): Promise<UserSummary> {
    const result = await query(
        `WITH created AS (
           INSERT INTO "Users" ("Email", "Name", "Image")
           VALUES ($1, $2, $3)
           RETURNING "Id", "Email", "Name"
         ), method AS (
           INSERT INTO "SignInMethods" ("UserId", "Provider", "Subject", "Email", "LastUsedAt")
           SELECT "Id", $4, $5, "Email", CURRENT_TIMESTAMP FROM created
         )
         SELECT "Id", "Email", "Name" FROM created`,
        [input.email, input.name, input.image, input.signIn.provider, input.signIn.subject]
    );
    return result.rows[0] as UserSummary;
}

/** The last app version whose What's new this user has seen (#35), or null before the first. */
export async function getLastSeenVersion(userId: number): Promise<string | null> {
    const result = await query(
        'SELECT "LastSeenVersion" FROM "Users" WHERE "Id" = $1',
        [userId]
    );
    const row = result.rows[0] as { LastSeenVersion: string | null } | undefined;
    return row?.LastSeenVersion ?? null;
}

export async function setLastSeenVersion(userId: number, version: string): Promise<void> {
    await query(
        'UPDATE "Users" SET "LastSeenVersion" = $1 WHERE "Id" = $2',
        [version, userId]
    );
}
