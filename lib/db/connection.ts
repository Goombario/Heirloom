import { Pool, PoolClient, QueryResult, types } from 'pg';
import { initializeSchema } from './init-schema';
import { initializeMembershipSchema, reconcileMembership } from './init-membership';
import { assertNotNewer, readStoredSchema, recordSchemaVersion } from './schema-version';
import { backupBeforeUpgrade } from './pre-upgrade-backup';
import { debugLog } from '@/lib/logger';

/**
 * Read `int8` (every `COUNT`, a `SUM` of integers, `Places."OsmId"`) as a number,
 * as PGlite does. node-pg's default is a string, so the same query typed
 * `childCount: number` returned "3" here and 3 in the static and desktop builds
 * (#868). Past `Number.MAX_SAFE_INTEGER` the text is kept rather than rounded;
 * PGlite returns a BigInt there, and no column of ours reaches it.
 */
function parseInt8(text: string): number | string {
    const n = Number(text);
    return Number.isSafeInteger(n) ? n : text;
}

const poolTypes = {
    getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
        oid === types.builtins.INT8 && format !== 'binary'
            ? parseInt8
            : types.getTypeParser(oid, format as 'text')) as typeof types.getTypeParser,
};

/**
 * Most connections the pool opens. 20 was far more than one family's server
 * uses at once, and each open connection is a Postgres process of its own: a
 * burst of requests opened all 20 and took Postgres from about 30 MB to 220 MB
 * until they idled out (#451). `DATABASE_POOL_MAX` overrides the default of 8.
 */
function poolMax(): number {
    const n = Number(process.env.DATABASE_POOL_MAX);
    return Number.isInteger(n) && n >= 1 ? n : 8;
}

/**
 * The pool and the schema gate, kept on `globalThis` (#451). Next.js loads this
 * module once for `instrumentation.ts` and again for the route handlers, so
 * module-level variables gave the server two pools, and the first request ran
 * the whole schema check a second time after start-up had already done it.
 */
interface ConnectionState {
    pool: Pool | null;
    schemaInitialized: boolean;
    schemaInitPromise: Promise<void> | null;
}
const STATE_KEY = Symbol.for('heirloom.db.connection');
const state: ConnectionState = ((globalThis as Record<symbol, ConnectionState | undefined>)[STATE_KEY] ??= {
    pool: null,
    schemaInitialized: false,
    schemaInitPromise: null,
});

function getPool(): Pool {
    if (!state.pool) {
        const connectionString = process.env.DATABASE_URL;
        if (!connectionString) {
            throw new Error('DATABASE_URL environment variable is not set');
        }

        const created = new Pool({
            connectionString,
            types: poolTypes,
            // No JIT: Postgres compiled the large list and tree queries on every
            // call, which cost more than running them (1.4 s of a 1.43 s people
            // search on a 10,000-person tree, #436). These queries are many short
            // per-row lookups, which JIT does not speed up.
            options: '-c jit=off',
            max: poolMax(),
            idleTimeoutMillis: 30000,
            // 2000 was too tight to survive a blip: every checkout failed at once and
            // every route 500'd together (2026-07-27). A slow connect is worth waiting
            // out; a failed one costs a whole request.
            connectionTimeoutMillis: 10000,
        });

        created.on('error', (err) => {
            console.error('Unexpected PostgreSQL pool error:', err);
            // Discard the pool rather than just logging. pg raises this for an idle
            // client that died, and usually evicts that one client itself — but we
            // cannot tell "one dead socket" from "every socket is dead", and the
            // second case used to persist until the process was restarted: all API
            // routes 500ing while Postgres itself was healthy and idle. Rebuilding is
            // cheap because getPool() is lazy — no connection is opened until the next
            // query — and `schemaInitialized` deliberately stays set, since the schema
            // lives in the database, which never went away.
            if (state.pool === created) state.pool = null;
            // Release whatever sockets the discarded pool still holds. In-flight
            // queries on already-checked-out clients finish; nothing new is routed
            // here because the singleton no longer points at it. Swallow the rejection
            // — end() throws if the pool already ended, and there is nothing to do
            // about it inside an error handler.
            void created.end().catch(() => {});
        });

        state.pool = created;
        debugLog('PostgreSQL pool created');
    }

    return state.pool;
}

/**
 * Ensure schema is initialized (runs once, subsequent calls are no-ops).
 *
 * Under the advisory lock it reads the version the last upgrade recorded in
 * `_SchemaMeta` (#355, ADR 0060), refuses a database a later release upgraded,
 * backs up one this build would upgrade, upgrades, and records this build's
 * version in the same transaction. A second replica waits on the lock and then
 * finds the work done.
 */
async function ensureSchema(): Promise<void> {
    if (state.schemaInitialized) return;
    if (!state.schemaInitPromise) {
        state.schemaInitPromise = (async () => {
            const client = await getPool().connect();
            try {
                await client.query('BEGIN');
                await client.query(`SELECT pg_advisory_xact_lock(hashtext('genealogy_schema_init'))`);
                const stored = await readStoredSchema(client);
                assertNotNewer(stored);
                // Before the first schema statement: the dump sees the old data.
                await backupBeforeUpgrade(stored);
                await initializeSchema(client);
                // Hosted membership (ADR 0029). DESKTOP_MODE has its own local-user
                // boundary and never creates or reads these tables.
                if (process.env.DESKTOP_MODE !== 'true') {
                    await initializeMembershipSchema(client);
                    await reconcileMembership(client);
                }
                await recordSchemaVersion(client);
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK').catch(() => {});
                throw err;
            } finally {
                client.release();
            }
        })()
            .then(() => {
                state.schemaInitialized = true;
                debugLog('Database schema initialized');
            })
            .catch((err) => {
                state.schemaInitPromise = null;
                throw err;
            });
    }
    return state.schemaInitPromise;
}

/**
 * Bring the schema up to date now, at server start (`instrumentation.ts`), so a
 * pre-upgrade backup delays readiness rather than the first request.
 */
export async function prepareDatabase(): Promise<void> {
    await ensureSchema();
}

/** Execute a single query using the pool */
export async function query(text: string, params?: unknown[]): Promise<QueryResult> {
    await ensureSchema();
    return getPool().query(text, params);
}

/** Get a client for transactions (must call client.release() when done) */
export async function getClient(): Promise<PoolClient> {
    await ensureSchema();
    return getPool().connect();
}

/** Close and reset the singleton pool for short-lived administrative CLIs. */
export async function closePool(): Promise<void> {
    const current = state.pool;
    state.pool = null;
    state.schemaInitialized = false;
    state.schemaInitPromise = null;
    if (current) await current.end();
}
