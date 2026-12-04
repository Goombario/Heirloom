# 0061 — A person is a user with sign-in methods, not a Google account

**Date:** 2026-12-04 · **Context:** #76, ADR 0029 · **Status:** Proposed · **Area:** auth / database

Until now the Google account was the person. `"Users"."GoogleId"` was `TEXT UNIQUE NOT NULL`,
every membership row was bound to a user *and* a Google account (ADR 0029), the session carried
the Google id, and the per-request check matched both. The desktop and static builds faked a
Google id (`desktop-local`, `local-web`) to fit. #76 adds Microsoft and generic OIDC sign-in,
so one person must be able to sign in more than one way, and an instance must be able to run
with no Google at all.

## Decision

1. **`"SignInMethods"` says who a person is.** One row per way a user signs in: `"Provider"`
   (`google`, later `microsoft-entra-id` or an OIDC provider id; `local` for the built-in user of
   the desktop and static builds) and `"Subject"`, the provider's stable id for the account,
   unique together. Every lookup of "which user is this sign-in" goes through it
   (`getUserSummaryBySignIn`).
2. **`"Users"."GoogleId"` is legacy.** It becomes nullable, new code neither reads nor writes it,
   and schema v79 copies it into `"SignInMethods"` for every user who has one and no method yet
   (`desktop-local` and `local-web` as `local`). Only users with no method at all, so a method
   removed later is never brought back. The column stays so a database restored from an older
   backup, and rows written by older versions or test seeds, still carry over.
3. **A membership is bound to the user, not the Google account.** `"Members"."UserId"` alone
   binds a row (it was already unique); the `members_bound` rule no longer needs `"GoogleId"`,
   which becomes a legacy column. An invitation is still matched by its email once, at the
   first sign-in with that verified address; from then on by the user, whichever method they
   use.
4. **A session's user id and its sign-in method must agree.** The token records the provider and
   subject it was minted for (`authProvider`, `authSubject`). The per-request check
   (`getMemberAccess(userId, signIn)`) counts a membership only while that method still belongs
   to that user, in the same single query. So a token naming another user's id borrows nothing
   (the guarantee the Google id gave before), and removing a method ends the sessions it
   started. Tokens minted before this carry only `googleId` and are read as a Google sign-in
   until they expire.
5. **Linking a new method to an existing user by email needs the provider's verified flag**, as
   linking a Google id did (#51). Hosted sign-in still refuses an invitation whose address
   already belongs to a user who doesn't have this method (ADR 0029's "someone else's history").
   Adding a second provider to an existing person is a deliberate step for #76's provider work,
   not something email matching does on its own: work-account email claims from Microsoft and
   generic OIDC are set by each organization's admin and are not verified, so trusting them
   would let one tenant claim another person's account.

## Consequences

- Who a user is no longer depends on Google: a user made from now on may have no `"GoogleId"`.
- Anything that creates a user must add its method in the same step (`insertUser` takes the
  method). Seed scripts and test setups that insert `"Users"` rows directly add a
  `"SignInMethods"` row too, or the static build can't find its built-in user.
- The per-request check joins one more indexed table; it stays one query, no cache.
- Rolling back to a release before v79 is a backup restore (ADR 0060): older code expects every
  user to have a `"GoogleId"`.

## Alternatives considered

- **Keep `"GoogleId"` and add a column per provider.** Every new provider would be a schema
  change, and one person could still hold only one account per provider.
- **Auth.js's own adapter tables (`accounts`).** They bring a second naming convention and a
  session model this app doesn't use (JWT sessions, PascalCase tables), for one table's worth of
  data.
- **Bind memberships to a sign-in method instead of the user.** A person with Google and
  Microsoft would need two memberships, and an admin would see one person twice.
- **Drop the token/method agreement check.** Tokens are signed, so a forged user id needs the
  secret; but the check costs nothing in the same query and is also what lets a removed method
  end its sessions.
