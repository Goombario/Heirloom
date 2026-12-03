import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SCHEMA_VERSION } from '@/lib/db/init-schema';
import { onPglite } from '../setup/db-helpers';

// The hosted schema marker (#355, ADR 0060). Each case boots the real
// connection module on its own scratch database, so writing an older or newer
// version never reaches the shared test database other files run against.

const baseUrl = process.env.DATABASE_URL;
// The hosted server's own path: real Postgres only, not the PGlite run of this suite.
const d = baseUrl && !onPglite() ? describe : describe.skip;

const SCRATCH = `heirloom_schema_marker_${process.pid}`;
let admin: Pool;
let scratch: Pool;
// Upgrading an older database writes a backup (#355); keep it out of ./data.
let dataDir: string;
const savedDataDir = process.env.DATA_DIR;

function scratchUrl(): string {
    const url = new URL(baseUrl!);
    url.pathname = `/${SCRATCH}`;
    return url.toString();
}

async function bootConnection() {
    vi.resetModules();
    process.env.DATABASE_URL = scratchUrl();
    return import('@/lib/db/connection');
}

async function storedVersions(): Promise<number[]> {
    const r = await scratch.query('SELECT "Version" FROM "_SchemaMeta"');
    return r.rows.map((row: { Version: number }) => row.Version);
}

d('hosted schema version marker (PostgreSQL)', () => {
    beforeAll(async () => {
        admin = new Pool({ connectionString: baseUrl, max: 1 });
        await admin.query(`DROP DATABASE IF EXISTS "${SCRATCH}"`);
        await admin.query(`CREATE DATABASE "${SCRATCH}"`);
        scratch = new Pool({ connectionString: scratchUrl(), max: 2 });
        dataDir = mkdtempSync(path.join(tmpdir(), 'schema-marker-'));
        process.env.DATA_DIR = dataDir;
        process.env.HEIRLOOM_SKIP_UPGRADE_BACKUP = 'true';
    });

    afterEach(async () => {
        process.env.DATABASE_URL = baseUrl;
    });

    afterAll(async () => {
        await scratch?.end();
        await admin?.query(`DROP DATABASE IF EXISTS "${SCRATCH}" WITH (FORCE)`);
        await admin?.end();
        process.env.DATABASE_URL = baseUrl;
        process.env.DATA_DIR = savedDataDir;
        delete process.env.HEIRLOOM_SKIP_UPGRADE_BACKUP;
        rmSync(dataDir, { recursive: true, force: true });
    });

    it('records this release\'s version on a first setup', async () => {
        const conn = await bootConnection();
        try {
            await conn.query('SELECT 1');
        } finally {
            await conn.closePool();
        }
        expect(await storedVersions()).toEqual([SCHEMA_VERSION]);
    });

    it('adds the marker to a database written before it existed', async () => {
        await scratch.query('DROP TABLE "_SchemaMeta"');
        const conn = await bootConnection();
        try {
            await conn.query('SELECT 1');
        } finally {
            await conn.closePool();
        }
        expect(await storedVersions()).toEqual([SCHEMA_VERSION]);
    });

    it('raises an older version to this release\'s', async () => {
        await scratch.query('UPDATE "_SchemaMeta" SET "Version" = $1', [SCHEMA_VERSION - 1]);
        const conn = await bootConnection();
        try {
            await conn.query('SELECT 1');
        } finally {
            await conn.closePool();
        }
        expect(await storedVersions()).toEqual([SCHEMA_VERSION]);
    });

    it('refuses a database a later release upgraded, and changes nothing', async () => {
        await scratch.query('UPDATE "_SchemaMeta" SET "Version" = $1', [SCHEMA_VERSION + 1]);
        const conn = await bootConnection();
        try {
            await expect(conn.query('SELECT 1')).rejects.toMatchObject({ name: 'SchemaNewerThanCodeError' });
            // Not memoized as done: every later query is refused too.
            await expect(conn.query('SELECT 1')).rejects.toMatchObject({ name: 'SchemaNewerThanCodeError' });
        } finally {
            await conn.closePool();
        }
        expect(await storedVersions()).toEqual([SCHEMA_VERSION + 1]);
    });
});
