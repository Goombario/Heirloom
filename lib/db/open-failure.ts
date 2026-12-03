/**
 * Why the local database couldn't open (#294), for the full-page recovery
 * screen. The open in `connection.pglite.ts` reports it; nothing here loads
 * PGlite, so the screen can read it from any build.
 *
 * - `reload`: anything unrecognised the first time (app files or the engine
 *   failed to load, an interrupted open, out of memory): Reload.
 * - `still`: the same open failed again after that reload this session.
 * - `damaged`: the database or the browser's storage reported damage.
 * - `unreadable`: the stored data directory is from an engine this build can't
 *   open or convert; known before opening, so no Reload is offered.
 * - `no-space`: the storage is full; only Try again, since restoring and
 *   erasing need space too.
 */
export type OpenFailureKind = 'reload' | 'still' | 'damaged' | 'unreadable' | 'no-space';

export interface OpenFailure {
  kind: OpenFailureKind;
  message: string;
  /** The stored `PG_VERSION`, when it could be read. */
  storedMajor: number | null;
}

/** Stored data from an engine this build neither opens nor converts. */
export class UnreadableDatabaseError extends Error {
  constructor(readonly storedMajor: number) {
    super(`The local database was written by an engine this version can't open (PG_VERSION ${storedMajor})`);
    this.name = 'UnreadableDatabaseError';
  }
}

/** Set for the rest of the session once an open has failed, so a second failure says so. */
const FAILED_KEY = 'heirloom.openFailed';

// Only messages from the engine itself: the browser's generic "Internal error opening
// backing store" also comes from private windows, profile locks and disk pressure,
// so it gets Reload first like any other unrecognised failure.
const DAMAGE = /could not read block|invalid page|could not locate a valid checkpoint record|checksum mismatch|page verification failed/i;
const NO_SPACE = /QuotaExceeded|quota exceeded|no space left|ENOSPC/i;

function errorText(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

/** The storage or disk is full. */
export function isNoSpaceError(err: unknown): boolean {
  return (err instanceof DOMException && err.name === 'QuotaExceededError') || NO_SPACE.test(errorText(err));
}

/** Sorts an open failure into the screen that answers it. `failedBefore`: an open already failed this session. */
export function classifyOpenFailure(err: unknown, failedBefore: boolean): OpenFailureKind {
  if (err instanceof UnreadableDatabaseError) return 'unreadable';
  const text = errorText(err);
  if (isNoSpaceError(err)) return 'no-space';
  if (DAMAGE.test(text)) return 'damaged';
  return failedBefore ? 'still' : 'reload';
}

let failure: OpenFailure | null = null;
const listeners = new Set<() => void>();
/** An open already failed in this page load: later failures before a reload are the same first one. */
let failedThisLoad = false;

export function getOpenFailure(): OpenFailure | null {
  return failure;
}

export function getServerOpenFailure(): OpenFailure | null {
  return null;
}

export function subscribeOpenFailure(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function failedThisSession(): boolean {
  try { return sessionStorage.getItem(FAILED_KEY) === '1'; } catch { return false; }
}

/** Record a failed open: which screen, the message, and the stored engine version. */
export function noteOpenFailure(err: unknown, storedMajor: number | null): void {
  const kind = classifyOpenFailure(err, failedThisSession() && !failedThisLoad);
  failedThisLoad = true;
  try { sessionStorage.setItem(FAILED_KEY, '1'); } catch { /* no marker: the next failure reads as the first */ }
  failure = { kind, message: errorText(err), storedMajor: err instanceof UnreadableDatabaseError ? err.storedMajor : storedMajor };
  listeners.forEach((l) => l());
}

/** The database opened (or was replaced): no screen, and the next failure is a first one again. */
export function clearOpenFailure(): void {
  try { sessionStorage.removeItem(FAILED_KEY); } catch { /* nothing to clear */ }
  failedThisLoad = false;
  if (failure === null) return;
  failure = null;
  listeners.forEach((l) => l());
}
