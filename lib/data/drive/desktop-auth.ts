import { DRIVE_DESKTOP_CLIENT_ID, DRIVE_DESKTOP_CLIENT_SECRET, DRIVE_SCOPE } from './config';
import { openInSystemBrowser } from '@/lib/desktop';

/**
 * Google sign-in for Drive backup in the desktop app (#6).
 *
 * Google refuses to sign in inside the app's webview and rejects its origin, so
 * this uses the native-app flow (RFC 8252): open Google's page in the system
 * browser, catch the redirect on `http://127.0.0.1:<port>` (the Rust
 * `browser_sign_in_*` commands), then trade the code for tokens with PKCE.
 *
 * Tokens live in memory only, like the web flow: the access token (~1 hour) and
 * the refresh token that renews it for the rest of the session. Nothing is
 * written to disk, so after a restart the first Drive action signs in again,
 * which is usually one click because Google remembers the account and the
 * grant. Keeping the refresh token in the system keychain is a follow-up (#251).
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
/** How long the app waits for the browser before giving up. */
export const SIGN_IN_TIMEOUT_SECS = 300;
const EXPIRY_SKEW_MS = 60_000;

/** The page the browser shows when Google sends it back, in the app's language. */
export interface SignInPages {
  lang: string;
  okTitle: string;
  okBody: string;
  failTitle: string;
  failBody: string;
}

/** Why a sign-in ended without a token. `cancelled` is the person's own choice and needs no message. */
export type SignInFailure = 'cancelled' | 'timed_out' | 'refused' | 'failed';

export class DesktopSignInError extends Error {
  constructor(readonly reason: SignInFailure, detail?: string) {
    super(detail ? `Google sign-in ${reason}: ${detail}` : `Google sign-in ${reason}`);
    this.name = 'DesktopSignInError';
  }
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  error?: string;
}

let accessToken: string | null = null;
let tokenExpiry = 0;
let refreshToken: string | null = null;
/** The sign-in page while the app waits for the browser, so it can be opened again. */
let pendingUrl: string | null = null;
let inFlight: Promise<string> | null = null;
let pages: SignInPages = {
  lang: 'en',
  okTitle: 'Google Drive is connected',
  okBody: 'You can close this tab and go back to Heirloom.',
  failTitle: "Google Drive wasn't connected",
  failBody: 'Close this tab, go back to Heirloom and press “Connect” to try again.',
};

const listeners = new Set<() => void>();
function notify() {
  for (const l of listeners) l();
}

/** Re-renders while a sign-in waits on the browser (for `useSyncExternalStore`). */
export function subscribeSignIn(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while the app waits for the person to finish in the browser. */
export function isWaitingForBrowser(): boolean {
  return pendingUrl !== null;
}

/** Sets the translated texts of the page the browser shows afterwards. */
export function setSignInPages(next: SignInPages): void {
  pages = next;
}

function base64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** The PKCE S256 challenge for a verifier. */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import('@tauri-apps/api/core');
  return tauriInvoke<T>(cmd, args);
}

async function postToken(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !data.access_token) {
    throw new DesktopSignInError('failed', data.error ?? `token endpoint ${res.status}`);
  }
  return data;
}

function keep(data: TokenResponse): string {
  accessToken = data.access_token!;
  tokenExpiry = Date.now() + (data.expires_in ?? 3600) * 1000;
  if (data.refresh_token) refreshToken = data.refresh_token;
  return accessToken;
}

function failureFor(err: unknown): DesktopSignInError {
  if (err instanceof DesktopSignInError) return err;
  const msg = String(err instanceof Error ? err.message : err);
  if (msg === 'cancelled') return new DesktopSignInError('cancelled');
  if (msg === 'timed_out') return new DesktopSignInError('timed_out');
  if (msg.startsWith('refused:')) return new DesktopSignInError('refused', msg.slice('refused:'.length));
  return new DesktopSignInError('failed', msg);
}

async function signInWithBrowser(): Promise<string> {
  const port = await invoke<number>('browser_sign_in_listen');
  const redirectUri = `http://127.0.0.1:${port}`;
  const state = randomToken();
  const verifier = randomToken();
  const params = new URLSearchParams({
    client_id: DRIVE_DESKTOP_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256',
    state,
    access_type: 'offline',
  });
  pendingUrl = `${AUTH_URL}?${params.toString()}`;
  notify();
  try {
    await openInSystemBrowser(pendingUrl);
    const code = await invoke<string>('browser_sign_in_wait', {
      expectedState: state,
      pages,
      timeoutSecs: SIGN_IN_TIMEOUT_SECS,
    });
    return keep(
      await postToken({
        code,
        client_id: DRIVE_DESKTOP_CLIENT_ID,
        client_secret: DRIVE_DESKTOP_CLIENT_SECRET,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    );
  } catch (err) {
    await invoke('browser_sign_in_cancel').catch(() => {});
    throw failureFor(err);
  } finally {
    pendingUrl = null;
    notify();
  }
}

async function refresh(): Promise<string | null> {
  if (!refreshToken) return null;
  try {
    return keep(
      await postToken({
        refresh_token: refreshToken,
        client_id: DRIVE_DESKTOP_CLIENT_ID,
        client_secret: DRIVE_DESKTOP_CLIENT_SECRET,
        grant_type: 'refresh_token',
      }),
    );
  } catch {
    // Revoked or expired: the next step signs in again in the browser.
    refreshToken = null;
    return null;
  }
}

/**
 * A valid access token: the one in memory, else a silent refresh, else a
 * sign-in in the browser. `interactive` always goes to the browser (Connect).
 * Concurrent callers share one sign-in.
 */
export async function getDesktopToken(interactive: boolean): Promise<string> {
  if (!interactive && accessToken && Date.now() < tokenExpiry - EXPIRY_SKEW_MS) return accessToken;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    if (!interactive) {
      const renewed = await refresh();
      if (renewed) return renewed;
    }
    return signInWithBrowser();
  })();
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

/** Opens the waiting sign-in page again, for a closed or lost browser tab. */
export async function reopenSignInPage(): Promise<void> {
  if (pendingUrl) await openInSystemBrowser(pendingUrl);
}

/** Stops waiting for the browser. The sign-in then fails as `cancelled`. */
export async function cancelDesktopSignIn(): Promise<void> {
  await invoke('browser_sign_in_cancel');
}

/** Revokes the grant with Google (best effort) and forgets every token. */
export async function signOutDesktop(): Promise<void> {
  const token = refreshToken ?? accessToken;
  accessToken = null;
  tokenExpiry = 0;
  refreshToken = null;
  if (token) {
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    }).catch(() => {});
  }
}
