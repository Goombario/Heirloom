import { SCHEMA_VERSION, type DbExecutor } from './init-schema';

/**
 * What a database says about its own schema before this build touches it (#355).
 *
 * - `empty`: no Heirloom tables yet, a first setup.
 * - `unversioned`: Heirloom tables but no `_SchemaMeta`. On the hosted server
 *   that is a database written before the marker existed (1.3.x and earlier),
 *   so it counts as older.
 * - `versioned`: the version the last successful upgrade recorded.
 */
export type StoredSchema =
    | { kind: 'empty' }
    | { kind: 'unversioned' }
    | { kind: 'versioned'; version: number };

/**
 * Read the stored schema. `to_regclass` returns NULL rather than throwing for a
 * missing table, so a first setup logs no "relation does not exist" error.
 */
export async function readStoredSchema(db: DbExecutor): Promise<StoredSchema> {
    const reg = await db.query(
        `SELECT to_regclass('"_SchemaMeta"') IS NOT NULL AS "meta", to_regclass('"People"') IS NOT NULL AS "people"`,
    );
    const row = reg.rows[0] as { meta?: boolean; people?: boolean } | undefined;
    if (row?.meta) {
        const v = await db.query(`SELECT MAX("Version") AS "v" FROM "_SchemaMeta"`);
        const version = (v.rows[0] as { v: number | null } | undefined)?.v;
        if (version !== null && version !== undefined) return { kind: 'versioned', version: Number(version) };
    }
    return row?.people ? { kind: 'unversioned' } : { kind: 'empty' };
}

/** The stored schema is newer than this build's: older code must not run on it. */
class SchemaNewerThanCodeError extends Error {
    constructor(readonly storedVersion: number) {
        super(
            `The database schema is version ${storedVersion}, newer than this release's ${SCHEMA_VERSION}. ` +
            'It was upgraded by a later release, and this one would run on tables it does not know. ' +
            'Start the later release again, or restore the backup taken before the upgrade (see SELF_HOSTING.md).',
        );
        this.name = 'SchemaNewerThanCodeError';
    }
}

/** Refuse a database a later release has upgraded (#355, ADR 0060). */
export function assertNotNewer(stored: StoredSchema): void {
    if (stored.kind === 'versioned' && stored.version > SCHEMA_VERSION) {
        throw new SchemaNewerThanCodeError(stored.version);
    }
}

/** Record this build's version after a successful upgrade, in the same transaction. */
export async function recordSchemaVersion(db: DbExecutor): Promise<void> {
    await db.query('CREATE TABLE IF NOT EXISTS "_SchemaMeta" ("Version" INTEGER NOT NULL)');
    await db.query('DELETE FROM "_SchemaMeta"');
    await db.query('INSERT INTO "_SchemaMeta" ("Version") VALUES ($1)', [SCHEMA_VERSION]);
}
