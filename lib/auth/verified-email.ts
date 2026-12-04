import { GOOGLE, MICROSOFT, OIDC } from './providers';

/**
 * Whether a sign-in's email address may claim an invitation or join an existing
 * account (#51, #76, ADR 0062). An address is trusted only when the provider vouches
 * for it, or when whoever runs the instance has said they trust its source.
 *
 * - Google: its `email_verified` flag.
 * - Microsoft: a work or school address is set by each organization's admin, and the
 *   `email` claim is not verified on its own. It counts when the token says the
 *   address's domain is verified by the account's own organization (`xms_edov`, an
 *   optional claim the app registration must ask for), when it carries
 *   `email_verified`, or when the account's tenant is on
 *   AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS (`personal` names Microsoft's tenant for
 *   personal accounts).
 * - An organization's own login: its `email_verified` flag, or every address when
 *   AUTH_OIDC_TRUST_EMAIL=true says this issuer only hands out addresses it controls.
 *
 * Only a boolean `true` counts: a string "true" is not the provider's flag.
 */

type Env = Record<string, string | undefined>;

/** Microsoft's tenant for personal accounts (outlook.com, hotmail.com, and the rest). */
export const MICROSOFT_PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

function trustedMicrosoftTenants(env: Env = process.env): Set<string> {
  const ids = (env.AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) => (s === 'personal' ? MICROSOFT_PERSONAL_TENANT : s));
  return new Set(ids);
}

export function isProfileEmailVerified(
  provider: string | undefined,
  profile: Record<string, unknown> | null | undefined,
  env: Env = process.env,
): boolean {
  if (!provider || !profile) return false;
  if (typeof profile.email !== 'string' || profile.email.trim() === '') return false;
  const flagged = profile.email_verified === true;
  switch (provider) {
    case GOOGLE:
      return flagged;
    case MICROSOFT: {
      if (flagged || profile.xms_edov === true) return true;
      const tid = typeof profile.tid === 'string' ? profile.tid.toLowerCase() : '';
      return tid !== '' && trustedMicrosoftTenants(env).has(tid);
    }
    case OIDC:
      return flagged || env.AUTH_OIDC_TRUST_EMAIL?.trim().toLowerCase() === 'true';
    default:
      return false;
  }
}
