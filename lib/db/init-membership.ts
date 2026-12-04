import { getAllowedEmails, getBootstrapEmail, isHostedProduction } from '@/lib/auth/allowed-emails';
import type { DbExecutor } from './init-schema';

/** Every admin log action. Literal SQL, never user input. */
const LOG_ACTIONS = [
  'invited', 'accepted', 'cancelled', 'role_changed', 'revoked', 'restored', 'bootstrap', 'seeded',
  'limit_changed', 'default_limit_changed',
] as const;
const LOG_ACTIONS_SQL = LOG_ACTIONS.map((a) => `'${a}'`).join(', ');

/**
 * Hosted membership (#656, ADR 0029): who may sign in to a hosted instance. These
 * tables live outside `initializeSchema` on purpose: the static/PGlite build and
 * DESKTOP_MODE never create or read them, so `connection.ts` runs this only on the
 * hosted path. A change here still bumps `SCHEMA_VERSION` (ADR 0060), or the
 * hosted server upgrades without its backup; `membership-schema-guard.test.ts`
 * stops it shipping without one.
 *
 * - "Members": one row per invited address. `invited` rows have no user; the first
 *   sign-in with that verified address binds the row to that `Users` row and makes
 *   it `active` (ADR 0061: bound to the user, whichever sign-in method they use;
 *   "GoogleId" is a legacy column no longer read or written). Revoking keeps the
 *   row so Restore access works.
 * - "MemberLog": the admin log. Never the tree audit log, never undoable.
 * - "MembershipMeta": one-off markers, such as the AUTH_ALLOWED_EMAILS seed, and the
 *   default per-person media limit an admin saved (#292).
 */
export async function initializeMembershipSchema(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS "Members" (
      "Id" SERIAL PRIMARY KEY,
      "Email" TEXT NOT NULL,
      "UserId" INTEGER REFERENCES "Users"("Id") ON DELETE CASCADE,
      "GoogleId" TEXT,
      "Role" TEXT NOT NULL CHECK ("Role" IN ('admin', 'member')),
      "Status" TEXT NOT NULL CHECK ("Status" IN ('invited', 'active', 'revoked')),
      "Origin" TEXT NOT NULL CHECK ("Origin" IN ('invite', 'bootstrap', 'seed')),
      "InvitedBy" INTEGER REFERENCES "Users"("Id") ON DELETE SET NULL,
      "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "UpdatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "ActivatedAt" TIMESTAMPTZ,
      "LastSignInAt" TIMESTAMPTZ,
      "RevokedAt" TIMESTAMPTZ,
      -- An invitation is bound to nobody; every other row is bound to one user,
      -- which is how the person is matched from then on (ADR 0061).
      CONSTRAINT "members_bound" CHECK (
        ("Status" = 'invited' AND "UserId" IS NULL)
        OR ("Status" <> 'invited' AND "UserId" IS NOT NULL)
      ),
      CONSTRAINT "members_email_normalized" CHECK ("Email" = lower(btrim("Email")) AND "Email" <> '')
    );
  `);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_members_email ON "Members"("Email");`);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_members_user ON "Members"("UserId") WHERE "UserId" IS NOT NULL;`);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_members_google ON "Members"("GoogleId") WHERE "GoogleId" IS NOT NULL;`);

  // "ActorId" NULL is the System (bootstrap, seed). "MemberId" has no FK: a
  // cancelled invitation's row is deleted and its log line stays.
  await db.query(`
    CREATE TABLE IF NOT EXISTS "MemberLog" (
      "Id" SERIAL PRIMARY KEY,
      "Action" TEXT NOT NULL CHECK ("Action" IN (${LOG_ACTIONS_SQL})),
      "MemberId" INTEGER,
      "Email" TEXT,
      "Role" TEXT,
      "Count" INTEGER,
      "ActorId" INTEGER REFERENCES "Users"("Id") ON DELETE SET NULL,
      "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_memberlog_created ON "MemberLog"("CreatedAt" DESC, "Id" DESC);`);

  // The per-person media limit (#292, ADR 0055): NULL "MediaLimitBytes" is the
  // default, "MediaUnlimited" is No limit. The default itself is a MembershipMeta key.
  await db.query(`ALTER TABLE "Members" ADD COLUMN IF NOT EXISTS "MediaLimitBytes" BIGINT CHECK ("MediaLimitBytes" > 0);`);
  await db.query(`ALTER TABLE "Members" ADD COLUMN IF NOT EXISTS "MediaUnlimited" BOOLEAN NOT NULL DEFAULT false;`);
  // What a limit change was changed from and to, for the admin log line.
  await db.query(`ALTER TABLE "MemberLog" ADD COLUMN IF NOT EXISTS "Detail" JSONB;`);
  // An instance made before the limit actions has the older list: widen it once.
  await db.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = '"MemberLog"'::regclass AND conname = 'MemberLog_Action_check'
           AND pg_get_constraintdef(oid) NOT LIKE '%default_limit_changed%'
      ) THEN
        ALTER TABLE "MemberLog" DROP CONSTRAINT "MemberLog_Action_check";
        ALTER TABLE "MemberLog" ADD CONSTRAINT "MemberLog_Action_check" CHECK ("Action" IN (${LOG_ACTIONS_SQL}));
      END IF;
    END $$;
  `);
  // v79 (#76, ADR 0061): a row is bound to a user, no longer to a Google account,
  // so a person can sign in with any of their methods. An instance made before
  // has the older rule that needed "GoogleId": replace it once.
  await db.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = '"Members"'::regclass AND conname = 'members_bound'
           AND pg_get_constraintdef(oid) LIKE '%GoogleId%'
      ) THEN
        ALTER TABLE "Members" DROP CONSTRAINT "members_bound";
        ALTER TABLE "Members" ADD CONSTRAINT "members_bound" CHECK (
          ("Status" = 'invited' AND "UserId" IS NULL)
          OR ("Status" <> 'invited' AND "UserId" IS NOT NULL)
        );
      END IF;
    END $$;
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS "MembershipMeta" (
      "Key" TEXT PRIMARY KEY,
      "Value" TEXT NOT NULL
    );
  `);
}

const SEEDED_KEY = 'allowlist_seeded';

/**
 * The startup steps of ADR 0029, run once per server process inside the schema
 * transaction (so two booting instances can't both seed):
 *
 * 1. On the first startup with the table, every AUTH_ALLOWED_EMAILS address with no
 *    row becomes a member: `active` when a `Users` row has that email, else
 *    `invited`. After that the variable is ignored, with a warning while it's set.
 * 2. When no active or invited admin exists, AUTH_BOOTSTRAP_EMAIL becomes one: its
 *    row is promoted and restored, or an invited admin row is created.
 * 3. Hosted production with no admin left logs an error: every sign-in is refused.
 *
 * Never logs an address (production logs stay free of family emails).
 */
export async function reconcileMembership(db: DbExecutor): Promise<void> {
  const seeded = await db.query(`SELECT 1 FROM "MembershipMeta" WHERE "Key" = $1`, [SEEDED_KEY]);
  const allowed = getAllowedEmails();
  if (seeded.rows.length === 0) {
    let count = 0;
    for (const email of new Set(allowed ?? [])) {
      const user = (await db.query(
        `SELECT "Id" FROM "Users" WHERE lower("Email") = $1 ORDER BY "Id" LIMIT 1`,
        [email],
      )).rows[0] as { Id: number } | undefined;
      // A user already bound to another row (a second address for one account) stays out.
      const bound = user
        ? (await db.query(`SELECT 1 FROM "Members" WHERE "UserId" = $1`, [user.Id])).rows.length > 0
        : false;
      const inserted = await db.query(
        `INSERT INTO "Members" ("Email", "UserId", "Role", "Status", "Origin", "ActivatedAt")
         VALUES ($1, $2, 'member', $3, 'seed', $4)
         ON CONFLICT ("Email") DO NOTHING
         RETURNING "Id"`,
        user && !bound
          ? [email, user.Id, 'active', new Date().toISOString()]
          : [email, null, 'invited', null],
      );
      if (inserted.rows.length > 0) count++;
    }
    if (count > 0) {
      await db.query(`INSERT INTO "MemberLog" ("Action", "Count") VALUES ('seeded', $1)`, [count]);
    }
    await db.query(`INSERT INTO "MembershipMeta" ("Key", "Value") VALUES ($1, $2)`, [SEEDED_KEY, new Date().toISOString()]);
  } else if (allowed !== null) {
    console.warn(
      '[config] AUTH_ALLOWED_EMAILS is still set but is no longer read: members are managed ' +
        'on the Members page. Remove the variable.',
    );
  }

  const hasAdmin = async () => (await db.query(
    `SELECT 1 FROM "Members" WHERE "Role" = 'admin' AND "Status" IN ('active', 'invited') LIMIT 1`,
  )).rows.length > 0;

  const bootstrap = getBootstrapEmail();
  if (bootstrap && !(await hasAdmin())) {
    const existing = (await db.query(`SELECT "Id", "Status" FROM "Members" WHERE "Email" = $1`, [bootstrap])).rows[0] as
      { Id: number; Status: string } | undefined;
    let memberId: number;
    if (existing) {
      await db.query(
        `UPDATE "Members"
            SET "Role" = 'admin',
                "Status" = CASE WHEN "Status" = 'revoked' THEN 'active' ELSE "Status" END,
                "RevokedAt" = NULL,
                "UpdatedAt" = CURRENT_TIMESTAMP
          WHERE "Id" = $1`,
        [existing.Id],
      );
      memberId = existing.Id;
    } else {
      memberId = ((await db.query(
        `INSERT INTO "Members" ("Email", "Role", "Status", "Origin") VALUES ($1, 'admin', 'invited', 'bootstrap') RETURNING "Id"`,
        [bootstrap],
      )).rows[0] as { Id: number }).Id;
    }
    await db.query(
      `INSERT INTO "MemberLog" ("Action", "MemberId", "Email", "Role") VALUES ('bootstrap', $1, $2, 'admin')`,
      [memberId, bootstrap],
    );
  }

  if (isHostedProduction() && !(await hasAdmin())) {
    console.error(
      '[config] SECURITY ERROR: this instance has no admin and AUTH_BOOTSTRAP_EMAIL is not set. ' +
        'Google sign-ins from anyone without an active membership will be refused. Set ' +
        'AUTH_BOOTSTRAP_EMAIL to your Google address and restart.',
    );
  }
}
