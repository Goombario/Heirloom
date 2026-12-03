# 0060 — The hosted server records its schema version and backs up before upgrading

**Date:** 2026-12-03 · **Context:** #355, ADR 0057 · **Status:** Proposed · **Area:** releases / database

The static and desktop builds have stored their schema version in `_SchemaMeta` since the PGlite
gate, so they know when they are about to upgrade an older database. The hosted server never did:
`ensureSchema()` in `lib/db/connection.ts` re-ran the idempotent schema statements on every start,
so it had no "about to upgrade" moment to take a backup at, and an older release would start on a
database a newer one had upgraded without noticing (ADR 0057 names this). #355 asked for an
automatic backup before every schema upgrade.

## Decision

1. **The hosted server keeps `_SchemaMeta` too.** Inside the locked schema transaction it reads the
   stored version first and writes `SCHEMA_VERSION` last, in the same transaction as the upgrade.
   The read and write live in `lib/db/schema-version.ts`.
2. **A database with Heirloom tables and no `_SchemaMeta` is older.** That is every hosted database
   written before 1.4.0. An empty database is a first setup.
3. **Older code refuses a newer database.** A stored version above this build's stops the start
   with `SchemaNewerThanCodeError`, and nothing is changed. Rolling the code back then says to
   restore the pre-upgrade backup instead of running on tables it doesn't know.
4. **Before upgrading data that exists, the server writes a `pg_dump`** (custom format) to
   `$DATA_DIR/backups/`, checks it with `pg_restore --list`, and only then upgrades. The backup
   runs inside the locked transaction, after the version read and before the first schema
   statement, so a second replica waits and then finds the work done.
5. **If the backup fails, the server doesn't start.** Setting `HEIRLOOM_SKIP_UPGRADE_BACKUP=true`
   lets it upgrade without one. Backups are never deleted by the app.
6. **The upgrade runs when the server starts** (`instrumentation.ts`), not on the first request,
   so a slow dump delays readiness rather than a request. The lazy call on every query stays.
7. **A change to the hosted membership schema (`init-membership.ts`) bumps `SCHEMA_VERSION`**
   from now on. ADR 0057 kept those tables outside the version; without a bump their changes
   would upgrade with no backup.

## Consequences

- The release image carries `postgresql-client`, and running from source needs `pg_dump` and
  `pg_restore` on the `PATH` (or `PG_BIN_DIR`). `pg_dump` must be at least the server's major
  version.
- Backups live on the `/data` volume beside the media: they survive redeploys but not the loss of
  the volume, and each one stays until someone deletes it.
- `lib/db/schema-version.ts` and the schema transaction in `lib/db/connection.ts` join the files
  ADR 0057's release check compares.
- Only releases from 1.4.0 refuse a newer database. Rolling back to 1.3.x from a later release
  still starts silently; the backup is the way back.

## Alternatives considered

- **The app's own `.hlbak` export.** Its metadata section is a PGlite `pg_dump`; the server would
  need `pg_dump` anyway, and `pg_restore` is the restore path hosted self-hosters already know.
- **A copy of every table in a `PreUpgrade` schema inside the database.** No tooling, but it doubles
  the database, is lost with it, and has no standard restore.
- **Upgrade anyway when the backup fails.** Rejected: an upgrade can't be undone by rolling the
  code back, so going ahead without a way back has to be a decision someone makes.
