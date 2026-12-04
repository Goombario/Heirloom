import type { Provider } from 'next-auth/providers';
import Google from 'next-auth/providers/google';
import MicrosoftEntraID from 'next-auth/providers/microsoft-entra-id';

/**
 * The sign-in providers an instance offers, each switched on by its own settings
 * (#76, ADR 0062). Google is no longer required: an instance may offer any mix of
 * Google, Microsoft and one organization's own OpenID Connect login, or none.
 * Edge-safe: reads settings only, so `auth.config.ts` and the proxy can import it.
 */

type Env = Record<string, string | undefined>;

/** Auth.js's id for each provider, which is also the start of `"SignInMethods"."Provider"`. */
export const GOOGLE = 'google';
export const MICROSOFT = 'microsoft-entra-id';
export const OIDC = 'oidc';

/** What the sign-in page needs to draw a button: the provider and, for OIDC, the name to show. */
export interface SignInButton {
  id: typeof GOOGLE | typeof MICROSOFT | typeof OIDC;
  /** The organization's name for the generic OIDC button (AUTH_OIDC_NAME). */
  name?: string;
}

const set = (v: string | undefined) => typeof v === 'string' && v.trim() !== '';

function isGoogleConfigured(env: Env = process.env): boolean {
  return set(env.AUTH_GOOGLE_ID) && set(env.AUTH_GOOGLE_SECRET);
}

function isMicrosoftConfigured(env: Env = process.env): boolean {
  return set(env.AUTH_MICROSOFT_ENTRA_ID_ID) && set(env.AUTH_MICROSOFT_ENTRA_ID_SECRET);
}

function isOidcConfigured(env: Env = process.env): boolean {
  return set(env.AUTH_OIDC_ISSUER) && set(env.AUTH_OIDC_ID) && set(env.AUTH_OIDC_SECRET);
}

/** The issuer as Auth.js checks it: trimmed, without a trailing slash. */
function oidcIssuer(env: Env = process.env): string {
  return (env.AUTH_OIDC_ISSUER ?? '').trim().replace(/\/+$/, '');
}

/** The buttons the sign-in page shows, in the mockup's order: Google, Microsoft, the organization. */
export function signInButtons(env: Env = process.env): SignInButton[] {
  const buttons: SignInButton[] = [];
  if (isGoogleConfigured(env)) buttons.push({ id: GOOGLE });
  if (isMicrosoftConfigured(env)) buttons.push({ id: MICROSOFT });
  if (isOidcConfigured(env)) {
    const name = env.AUTH_OIDC_NAME?.trim();
    buttons.push(name ? { id: OIDC, name } : { id: OIDC });
  }
  return buttons;
}

/** The Auth.js provider list for these settings. */
export function authProviders(env: Env = process.env): Provider[] {
  const providers: Provider[] = [];
  if (isGoogleConfigured(env)) {
    providers.push(Google({
      clientId: env.AUTH_GOOGLE_ID,
      clientSecret: env.AUTH_GOOGLE_SECRET,
      authorization: { params: { prompt: 'select_account' } },
    }));
  }
  if (isMicrosoftConfigured(env)) {
    providers.push(MicrosoftEntraID({
      clientId: env.AUTH_MICROSOFT_ENTRA_ID_ID,
      clientSecret: env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
      // Unset: any work, school or personal Microsoft account (/common/v2.0).
      issuer: env.AUTH_MICROSOFT_ENTRA_ID_ISSUER?.trim() || 'https://login.microsoftonline.com/common/v2.0',
      // No User.Read: the provider's default asks for it only to fetch a profile
      // photo from Microsoft Graph, which Heirloom never shows (it draws initials).
      authorization: { params: { scope: 'openid profile email', prompt: 'select_account' } },
      profile: (p) => ({ id: p.sub, name: p.name, email: p.email ?? null, image: null }),
    }));
  }
  if (isOidcConfigured(env)) {
    providers.push({
      id: OIDC,
      name: env.AUTH_OIDC_NAME?.trim() || 'OpenID Connect',
      type: 'oidc',
      issuer: oidcIssuer(env),
      clientId: env.AUTH_OIDC_ID,
      clientSecret: env.AUTH_OIDC_SECRET,
      authorization: { params: { scope: 'openid profile email' } },
    });
  }
  return providers;
}

/**
 * The `"SignInMethods"."Provider"` a sign-in is stored under (ADR 0061). Google and
 * Microsoft are their Auth.js ids. The generic OIDC login carries its issuer
 * (`oidc:https://login.example.org`), so pointing AUTH_OIDC_ISSUER at another
 * organization can never match a subject the first one issued.
 */
export function signInProviderKey(provider: string, profile: object | null | undefined, env: Env = process.env): string {
  if (provider !== OIDC) return provider;
  const claimed = (profile as { iss?: unknown } | null | undefined)?.iss;
  const iss = typeof claimed === 'string' && claimed ? claimed.replace(/\/+$/, '') : oidcIssuer(env);
  return `${OIDC}:${iss}`;
}
