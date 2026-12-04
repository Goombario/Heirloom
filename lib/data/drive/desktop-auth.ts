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
 * The Rust side (`drive_token_*`, #412) trades the code for tokens and keeps
 * the refresh token: in memory, and in the system's password store so the next
 * launch needs no sign-in. Page scripts only ever see access tokens (~1 hour).
 * Without a password store the sign-in lasts until the app closes, as before.
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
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

/** What the Rust side hands back: never the refresh token. */
interface Granted {
  accessToken: string;
  expiresIn: number;
  remembered: boolean;
}

/**
 * Whether the sign-in outlasts a restart: `true` once it is in the password
 * store, `false` when this computer has none, `null` until known.
 */
export type Remembered = boolean | null;

/** How the check of the stored sign-in at launch ended. */
export type StoredSignIn = 'ok' | 'none' | 'refused' | 'failed';

let accessToken: string | null = null;
let tokenExpiry = 0;
let remembered: Remembered = null;
let launchCheck: Promise<StoredSignIn> | null = null;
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

/** Whether the sign-in is kept in the password store (for `useSyncExternalStore`). */
export function getRemembered(): Remembered {
  return remembered;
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

const client = () => ({ clientId: DRIVE_DESKTOP_CLIENT_ID, clientSecret: DRIVE_DESKTOP_CLIENT_SECRET });

function keep(granted: Granted): string {
  accessToken = granted.accessToken;
  tokenExpiry = Date.now() + (granted.expiresIn || 3600) * 1000;
  if (remembered !== granted.remembered) {
    remembered = granted.remembered;
    notify();
  }
  return accessToken;
}

function failureFor(err: unknown): DesktopSignInError {
  if (err instanceof DesktopSignInError) return err;
  const msg = String(err instanceof Error ? err.message : err);
  if (msg === 'cancelled') return new DesktopSignInError('cancelled');
  if (msg === 'timed_out') return new DesktopSignInError('timed_out');
  if (msg.startsWith('refused:')) return new DesktopSignInError('refused', msg.slice('refused:'.length));
  if (msg.startsWith('failed:')) return new DesktopSignInError('failed', msg.slice('failed:'.length));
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
      await invoke<Granted>('drive_token_exchange', {
        client: client(),
        code,
        codeVerifier: verifier,
        redirectUri,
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

type Refreshed = { token: string } | { reason: 'none' | 'refused' };

/**
 * A new access token from the refresh token the Rust side holds or stored.
 * `none`: nothing to refresh with (or no password store); `refused`: Google
 * ended the grant and the stored token is gone. Offline and other failures
 * throw, and the stored sign-in stays for the next try.
 */
async function refresh(): Promise<Refreshed> {
  try {
    return { token: keep(await invoke<Granted>('drive_token_refresh', { client: client() })) };
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (msg === 'refused') return { reason: 'refused' };
    if (msg === 'none' || msg === 'no_store') {
      if (msg === 'no_store' && remembered !== false) {
        remembered = false;
        notify();
      }
      return { reason: 'none' };
    }
    throw failureFor(err);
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
      // Nothing stored, or revoked mid-session: sign in again in the browser.
      if ('token' in renewed) return renewed.token;
    }
    return signInWithBrowser();
  })();
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

/**
 * At launch, renews the sign-in stored by an earlier run, once per run, so a
 * sign-in Google has ended shows as disconnected before anyone presses Back up
 * (#412). Never opens the browser.
 */
export function checkStoredSignIn(): Promise<StoredSignIn> {
  launchCheck ??= (async () => {
    try {
      const renewed = await refresh();
      return 'token' in renewed ? 'ok' : renewed.reason;
    } catch {
      return 'failed';
    }
  })();
  return launchCheck;
}

/** Opens the waiting sign-in page again, for a closed or lost browser tab. */
export async function reopenSignInPage(): Promise<void> {
  if (pendingUrl) await openInSystemBrowser(pendingUrl);
}

/** Stops waiting for the browser. The sign-in then fails as `cancelled`. */
export async function cancelDesktopSignIn(): Promise<void> {
  await invoke('browser_sign_in_cancel');
}

/**
 * Forgets the sign-in: the Rust side deletes the stored refresh token and
 * revokes it with Google. An access token without one is revoked here. Throws
 * when the stored sign-in survives (password store and Google both failed).
 */
export async function signOutDesktop(): Promise<void> {
  const token = accessToken;
  accessToken = null;
  tokenExpiry = 0;
  let revoked: boolean;
  try {
    revoked = await invoke<boolean>('drive_token_forget');
  } catch (err) {
    // The stored sign-in could be neither deleted nor revoked, so it would come
    // back at the next launch: stay connected and say so.
    throw failureFor(err);
  }
  if (!revoked && token) {
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    }).catch(() => {});
  }
}
