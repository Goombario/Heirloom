# 0062 — Sign-in providers come from settings, and an invitation trusts only a vouched-for address

**Date:** 2026-12-04 · **Context:** #76, ADR 0029, ADR 0061 · **Status:** Proposed · **Area:** auth

ADR 0061 made a person a user with sign-in methods. #76 adds the methods: Microsoft (work,
school and personal accounts) and one organization's own OpenID Connect login, beside Google,
so an instance can run with no Google at all. Invitations are matched by email, and a work
address from Microsoft or an organization's login is set by that organization's admin, not
proven by the person.

## Decision

1. **Each provider is on when its settings are.** Google with `AUTH_GOOGLE_ID` and
   `AUTH_GOOGLE_SECRET`, Microsoft with `AUTH_MICROSOFT_ENTRA_ID_ID` and `_SECRET`, an
   organization's login with `AUTH_OIDC_ISSUER`, `AUTH_OIDC_ID` and `AUTH_OIDC_SECRET`
   (`lib/auth/providers.ts`). None is required. The sign-in page is rendered per request and
   shows a button for each one on, and only those (mockup F1); with none it says the site isn't
   set up for signing in. One OIDC login per instance.
2. **An organization's login is stored under its issuer.** Its `"SignInMethods"."Provider"` is
   `oidc:<issuer>`, so pointing the setting at another organization can never match a subject the
   first one issued. Google and Microsoft keep their Auth.js ids. Microsoft people are known by
   the app registration's own `sub`; a new registration means inviting them again.
3. **An address claims an invitation only when its source vouches for it**
   (`lib/auth/verified-email.ts`), and only a boolean `true` counts:
   - Google: `email_verified`.
   - Microsoft: `xms_edov` (the address's domain is verified by the account's own organization;
     an optional claim the app registration adds) or `email_verified`, or the account's tenant is
     on `AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS`, where `personal` names Microsoft's tenant for
     personal accounts. The `email` claim alone never counts: another tenant's admin can set
     any address on an account (the "nOAuth" takeover).
   - An organization's login: `email_verified`, or every address when `AUTH_OIDC_TRUST_EMAIL=true`
     says its admin only hands out addresses the organization controls.
   The same rule gates pending shares (ADR 0041) and linking a method to an existing user by
   email. Once a person is in, they are known by the method (ADR 0061), not the address.
4. **A refused sign-in returns to the sign-in page and names the provider** (mockup F2):
   `/auth/signin?error=AccessDenied&provider=<id>`. The page names a provider only if it is one
   this site offers. A failure of the check itself still refuses, through the error page.
5. **Heirloom asks Microsoft only for `openid profile email`.** The Auth.js provider's default
   also asks for Graph `User.Read` to fetch a photo, which Heirloom never shows.

## Consequences

- A self-hoster can run on Microsoft or their own identity server alone.
- Personal Microsoft accounts can't claim invitations until the instance lists `personal`; work
  accounts need `xms_edov` in the app registration or their tenant listed. SELF_HOSTING.md says
  how, and the bootstrap address follows the same rule.
- Changing a provider's app registration or issuer strands its members' methods; an admin
  invites them again.
- The sign-in page is no longer prerendered on the hosted build (one `connection()` per visit).

## Alternatives considered

- **Trust every provider's email, as with Google.** A work address is an admin's say-so; any
  Entra tenant could claim an invitation sent to someone else's address.
- **Trust personal Microsoft accounts by default.** Microsoft says the `email` claim isn't
  guaranteed to be correct and mustn't be used for authorization, for personal and work accounts
  alike, and doesn't list `xms_edov` for personal accounts.
  Opting in keeps the default safe; an instance owner who accepts it adds one word.
- **Key Microsoft people by `oid` + `tid`.** Stable across app registrations, but `sub` is
  the id the provider and Auth.js already give, and one registration per instance is the norm.
- **Several OIDC logins.** No asked-for case yet; the settings would need a list format.
- **Fetch the provider list on the client (`getProviders`).** One more request and a flash of
  an empty page before the buttons appear.
