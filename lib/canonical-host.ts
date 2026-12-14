/**
 * Opt-in redirect to the site's one sign-in address (see proxy.ts).
 *
 * Sign-in only works on the address in NEXTAUTH_URL: Auth.js builds the
 * provider callback from it. A server that answers on more than one address
 * (an old Railway domain kept after a move, say) can set
 * AUTH_REDIRECT_TO_CANONICAL=true to send every other address there, path and
 * query kept. Off by default so local development, which is reached by
 * localhost, LAN IP and tunnel alike, is never redirected. Edge-safe.
 */

/** The health check path: Railway probes it under its own host name. */
const EXEMPT_PATHS = new Set(['/api/desktop']);

type Env = Record<string, string | undefined>;

/** The request's public host: the proxy's forwarded host, else the Host header. */
function requestHost(headers: Headers): string | null {
  const raw = headers.get('x-forwarded-host') ?? headers.get('host');
  const host = raw?.split(',')[0]?.trim();
  return host || null;
}

/**
 * Whether a request host names the canonical one. Parsed with the canonical
 * scheme so case and a spelled-out default port (`host:443`) still match: a
 * proxy that sends one must not get every request redirected to itself.
 */
function isCanonicalHost(host: string, canonical: URL): boolean {
  try {
    return new URL(`${canonical.protocol}//${host}`).host === canonical.host;
  } catch {
    return false;
  }
}

/**
 * The URL to redirect this request to, or null to serve it here. Redirects
 * only when the opt-in is on, NEXTAUTH_URL (or AUTH_URL) parses, and the
 * request came in on a different host.
 */
export function canonicalRedirectUrl(
  headers: Headers,
  url: { pathname: string; search: string },
  env: Env = process.env,
): URL | null {
  if (env.AUTH_REDIRECT_TO_CANONICAL !== 'true') return null;
  if (EXEMPT_PATHS.has(url.pathname)) return null;

  const base = env.AUTH_URL || env.NEXTAUTH_URL;
  if (!base) return null;
  let canonical: URL;
  try {
    canonical = new URL(base);
  } catch {
    return null;
  }

  const host = requestHost(headers);
  if (!host || isCanonicalHost(host, canonical)) return null;
  // Set the parts, never resolve the path against the origin: a path such as
  // `//evil.example` would resolve to another host (an open redirect).
  const target = new URL(canonical.origin);
  target.pathname = url.pathname;
  target.search = url.search;
  return target;
}
