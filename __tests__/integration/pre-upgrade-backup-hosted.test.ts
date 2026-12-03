import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { Pool } from 'pg';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SCHEMA_VERSION } from '@/lib/db/init-schema';
import { onPglite } from '../setup/db-helpers';

// The backup before a hosted schema upgrade (#355, ADR 0060), with the real
// pg_dump and pg_restore against a scratch database: an older database is backed
// up before it is upgraded, the backup restores to the pre-upgrade data, and a
// current one is left alone.

const baseUrl = process.env.DATABASE_URL;
function hasPgTools(): boolean {
    try {
        execFileSync('pg_dump', ['--version']);
        execFileSync('pg_restore', ['--version']);
        execFileSync('psql', ['--version']);
        return true;
    } catch {
        return false;
    }
}
// The hosted server's own path: real Postgres only, not the PGlite run of this suite.
const d = baseUrl && !onPglite() && hasPgTools() ? describe : describe.skip;

const SCRATCH = `heirloom_pre_upgrade_${process.pid}`;
const RESTORED = `heirloom_pre_upgrade_restored_${process.pid}`;
let admin: Pool;
let scratch: Pool;
let dataDir: string;
const savedDataDir = process.env.DATA_DIR;

function urlFor(db: string): string {
    const url = new URL(baseUrl!);
    url.pathname = `/${db}`;
    return url.toString();
}

async function boot(): Promise<void> {
    vi.resetModules();
    process.env.DATABASE_URL = urlFor(SCRATCH);
    const conn = await import('@/lib/db/connection');
    try {
        await conn.prepareDatabase();
    } finally {
        await conn.closePool();
    }
}

const backups = () => {
    const dir = path.join(dataDir, 'backups');
    return existsSync(dir) ? readdirSync(dir).sort() : [];
};

d('pre-upgrade backup (PostgreSQL)', () => {
    beforeAll(async () => {
        admin = new Pool({ connectionString: baseUrl, max: 1 });
        for (const db of [SCRATCH, RESTORED]) await admin.query(`DROP DATABASE IF EXISTS "${db}"`);
        await admin.query(`CREATE DATABASE "${SCRATCH}"`);
        scratch = new Pool({ connectionString: urlFor(SCRATCH), max: 2 });
        dataDir = mkdtempSync(path.join(tmpdir(), 'pre-upgrade-it-'));
        process.env.DATA_DIR = dataDir;
        delete process.env.HEIRLOOM_SKIP_UPGRADE_BACKUP;
        vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
        process.env.DATABASE_URL = baseUrl;
        delete process.env.PG_BIN_DIR;
    });

    afterAll(async () => {
        await scratch?.end();
        for (const db of [SCRATCH, RESTORED]) await admin?.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);
        await admin?.end();
        process.env.DATABASE_URL = baseUrl;
        process.env.DATA_DIR = savedDataDir;
        rmSync(dataDir, { recursive: true, force: true });
    });

    it('takes no backup on a first setup', async () => {
        await boot();
        expect(backups()).toEqual([]);
    });

    it('takes no backup when the database is current', async () => {
        await scratch.query(`INSERT INTO "Users" ("Email","GoogleId") VALUES ('before@test.local','g-before')`);
        await boot();
        expect(backups()).toEqual([]);
    });

    it('backs up an older database before upgrading it, and the backup restores the old data', async () => {
        await scratch.query('UPDATE "_SchemaMeta" SET "Version" = $1', [SCHEMA_VERSION - 1]);

        await boot();

        const files = backups();
        expect(files).toHaveLength(1);
        expect(files[0]).toMatch(new RegExp(`^pre-upgrade-v${SCHEMA_VERSION - 1}-to-v${SCHEMA_VERSION}-\\d{8}T\\d{6}Z\\.dump$`));
        expect((await scratch.query('SELECT "Version" FROM "_SchemaMeta"')).rows).toEqual([{ Version: SCHEMA_VERSION }]);

        // The restore SELF_HOSTING.md describes, into an empty database.
        await admin.query(`CREATE DATABASE "${RESTORED}"`);
        // pg_restore 17+ writes `SET transaction_timeout`, which a 16 server rejects (CI's client is newer than its server).
        execFileSync('bash', ['-o', 'pipefail', '-c',
            `pg_restore --no-owner --no-privileges --file=- "$BACKUP" | grep -v '^SET transaction_timeout' | psql --single-transaction -v ON_ERROR_STOP=1 --quiet --dbname="$TARGET"`],
            { env: { ...process.env, BACKUP: path.join(dataDir, 'backups', files[0]), TARGET: urlFor(RESTORED) } });
        const restored = new Pool({ connectionString: urlFor(RESTORED), max: 1 });
        try {
            expect((await restored.query('SELECT "Version" FROM "_SchemaMeta"')).rows).toEqual([{ Version: SCHEMA_VERSION - 1 }]);
            expect((await restored.query(`SELECT "Email" FROM "Users" WHERE "Email" = 'before@test.local'`)).rowCount).toBe(1);
        } finally {
            await restored.end();
        }
    });

    it('backs up a database written before the version marker', async () => {
        await scratch.query('DROP TABLE "_SchemaMeta"');
        await boot();
        expect(backups().filter((f) => f.startsWith('pre-upgrade-unversioned-'))).toHaveLength(1);
    });

    it('does not upgrade when the backup fails', async () => {
        await scratch.query('UPDATE "_SchemaMeta" SET "Version" = $1', [SCHEMA_VERSION - 1]);
        process.env.PG_BIN_DIR = '/nonexistent';
        const before = backups();

        await expect(boot()).rejects.toMatchObject({ name: 'PreUpgradeBackupError' });

        expect((await scratch.query('SELECT "Version" FROM "_SchemaMeta"')).rows).toEqual([{ Version: SCHEMA_VERSION - 1 }]);
        expect(backups()).toEqual(before);
    });
});
