/**
 * What the local database's update is doing (#283), for the app-wide card that
 * says so. The open in `connection.pglite.ts` reports it; nothing here loads
 * PGlite, so the card can read it from any build.
 *
 * - `updating`: the stored schema is older than this build's, or the one-time
 *   engine conversion is running; that one carries its step (read, convert,
 *   write back).
 * - `waiting`: a tab still on an older build holds the database.
 * - `no-space`: too little storage for the converted copy; nothing was changed.
 * - `done`: an update finished this visit.
 */
export type UpgradeStatus =
  | { state: 'idle' }
  | { state: 'updating'; step?: 1 | 2 | 3 }
  | { state: 'waiting' }
  | { state: 'no-space' }
  | { state: 'done' };

/** The conversion's step count: read, convert, write back. */
export const UPGRADE_STEPS = 3;

const IDLE: UpgradeStatus = { state: 'idle' };
let status: UpgradeStatus = IDLE;
const listeners = new Set<() => void>();

export function getUpgradeStatus(): UpgradeStatus {
  return status;
}

export function getServerUpgradeStatus(): UpgradeStatus {
  return IDLE;
}

export function setUpgradeStatus(next: UpgradeStatus): void {
  status = next;
  listeners.forEach((l) => l());
}

export function subscribeUpgradeStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The storage check before the conversion failed: free space, then try again. */
export class UpgradeNoSpaceError extends Error {
  constructor() {
    super('Not enough storage to upgrade the local database; free some space and reload');
    this.name = 'UpgradeNoSpaceError';
  }
}
