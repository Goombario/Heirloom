import { prepareDatabase } from './connection';

/** Errors that must stop the server rather than wait for the first request to retry. */
const FATAL = new Set(['SchemaNewerThanCodeError', 'PreUpgradeBackupError']);

/**
 * Upgrade the hosted database when the server starts (#355, ADR 0060).
 *
 * A database a later release upgraded, or a backup that failed, stops the
 * process with the reason, so the host shows a failed start instead of a
 * server that answers every request with an error. Anything else, such as a
 * database that isn't up yet, is logged and left to the lazy upgrade on the
 * first query, as before.
 */
export async function prepareDatabaseAtStart(exit: (code: number) => never = process.exit): Promise<void> {
    if (!process.env.DATABASE_URL) return;
    try {
        await prepareDatabase();
    } catch (err) {
        const e = err as Error;
        if (FATAL.has(e?.name)) {
            console.error(`[heirloom] ${e.message}`);
            exit(1);
        }
        console.error('[heirloom] The database was not ready at start; the first request will try again.', err);
    }
}
