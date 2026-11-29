# 0057 — A patch release never changes the database schema

**Date:** 2026-11-29 · **Context:** #297, #811 · **Status:** Proposed · **Area:** releases / database

Heirloom upgrades its database when it starts: new tables, columns and functions, and data rewrites,
none of which rolling the code back reverses. Self-hosters are told to pin a release line, such as
`ghcr.io/goombario/heirloom:1.3`, and the Railway template (#297) does the same. A pinned line takes
each new patch release on the next redeploy, or on its own with Railway's automatic image updates,
without anyone deciding to upgrade. If a patch release changed the schema, a self-hoster's data would
be upgraded with no chance to back up first. The maintainer decided on 2026-11-29 that schema
changes ship only in releases people move to on purpose.

## Decision

1. **A patch release (`x.y.Z`, Z > 0) changes nothing about the database's shape or stored data.**
   That covers:
   - a `SCHEMA_VERSION` bump;
   - any change to `initializeSchema` or a migration: tables, columns, indexes, constraints, SQL
     functions or triggers, including the hosted membership tables that sit outside
     `SCHEMA_VERSION` (ADR 0055);
   - a migration that rewrites stored values.
2. **Schema changes ship in a minor (`x.Y.0`) or major (`X.0.0`) release.** A self-hoster reaches
   that release only by changing their pinned line, after the backup `SELF_HOSTING.md` asks for.
3. **The same rule covers release candidates.** An rc of a patch release (`1.3.2-rc.1`) follows the
   patch rule; a schema change needs an rc of the next minor (`1.4.0-rc.1`).
4. **Planning follows the rule.** An issue whose fix needs a schema change belongs in the next minor
   milestone, not a patch milestone. If a schema change is already on `main` when a patch release is
   planned, the release becomes the next minor, or the change is reverted until then.
5. **The release checks it.** Before the release PR, compare the schema files on `main` with the
   last release tag: `lib/db/init-schema.ts`, `lib/db/init-membership.ts`, `lib/db/ensure-schema.ts`,
   `lib/db/place-text-migration.ts` and `lib/db/backfill-*.ts`. A difference in what they create or
   rewrite means the release is `x.Y.0` or `X.0.0`, and the upgrade gate (#811) runs as usual.

6. **It applies from the release after 1.3.2.** When the rule was decided, no deployment used the
   Railway template yet, and 1.3.2 was already planned with a schema change (#315, `SCHEMA_VERSION`
   77 → 78). 1.3.2 ships it as planned; its release notes say to back up before upgrading. Every
   later patch release follows the rule.

## Consequences

- A bug fix that needs a schema change waits for the next minor release, or makes the next release
  a minor one.
- Pinning a minor line is safe to recommend and to automate: everything a patch release brings is
  code only, so redeploys and automatic image updates can't touch stored data.
- The rule protects hosted self-hosters, who choose their line. It does little for the static site,
  whose visitors get whatever the maintainer deploys, or for desktop users, who install a release
  by hand; those rely on the backup prompts and the upgrade gate (#811).
- The rule gives people the chance to back up; it doesn't back anything up. An automatic backup
  before a schema upgrade is #355.

## Alternatives considered

- **Allow "safe" schema changes in a patch.** Additive changes, such as a new table or column or a
  redefined SQL function (#315 redefines two sort functions), could be argued to be harmless in a
  patch. Rejected: whether a change is safe is a judgement call made under release pressure, and
  even an additive change can't be undone by rolling the code back. The hosted server runs older
  code against a newer database without refusing it, so a "safe" change that turns out not to be
  leaves the self-hoster with no clean way back. A version number costs nothing; a blanket rule
  needs no judgement.
- **Schema changes only in a major release.** Stricter than needed: self-hosters pin a minor line,
  so a minor release is already one they move to on purpose. Requiring a major would make every
  schema change a 2.0, 3.0 and so on.
