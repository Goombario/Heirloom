import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The hosted backup before a schema upgrade (#355). pg_dump and pg_restore are
// faked here; the Postgres integration suite runs the real ones.

vi.mock('@/lib/db/init-schema', () => ({ SCHEMA_VERSION: 80 }));

interface FakeRun { code?: number; stdout?: string; stderr?: string; error?: NodeJS.ErrnoException; writes?: boolean }
const runs: FakeRun[] = [];
const spawn = vi.fn((command: string, args: string[]) => {
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const next = runs.shift() ?? {};
    setImmediate(() => {
        if (next.error) { child.emit('error', next.error); return; }
        const file = args.find((a) => a.startsWith('--file='))?.slice('--file='.length);
        if (file && next.writes !== false) writeFileSync(file, 'PGDMP fake');
        if (next.stdout) child.stdout.emit('data', Buffer.from(next.stdout));
        if (next.stderr) child.stderr.emit('data', Buffer.from(next.stderr));
        child.emit('close', next.code ?? 0);
    });
    void command;
    return child;
});
vi.mock('child_process', () => ({ spawn, default: { spawn } }));

const LISTING = ';\n; Archive created\n3400; 0 16400 TABLE DATA public People postgres\n';
let dataDir: string;

beforeEach(() => {
    runs.length = 0;
    spawn.mockClear();
    dataDir = mkdtempSync(path.join(tmpdir(), 'pre-upgrade-'));
    process.env.DATA_DIR = dataDir;
    process.env.DATABASE_URL = 'postgresql://heirloom:s3cr%40t@db.internal:5432/heirloom?sslmode=require';
    delete process.env.HEIRLOOM_SKIP_UPGRADE_BACKUP;
    delete process.env.PG_BIN_DIR;
    delete process.env.DESKTOP_MODE;
    vi.stubEnv('NODE_ENV', 'test');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

const backups = () => (existsSync(path.join(dataDir, 'backups')) ? readdirSync(path.join(dataDir, 'backups')) : []);
const NOW = new Date('2026-12-03T05:15:00.123Z');

describe('backupBeforeUpgrade', () => {
    it('backs up an older database, reads it back, and names it by version and time', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        runs.push({}, { stdout: LISTING });

        const file = await backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW);

        expect(file).toBe(path.join(dataDir, 'backups', 'pre-upgrade-v79-to-v80-20261203T051500Z.dump'));
        expect(backups()).toEqual(['pre-upgrade-v79-to-v80-20261203T051500Z.dump']);
        const [dumpCall, listCall] = spawn.mock.calls;
        expect(dumpCall[0]).toBe('pg_dump');
        expect(dumpCall[1]).toEqual(expect.arrayContaining(['--format=custom', '--no-owner', '--no-privileges']));
        expect(listCall[0]).toBe('pg_restore');
        expect(listCall[1][0]).toBe('--list');
    });

    it('keeps the password out of the arguments and keeps the other URL options', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        runs.push({}, { stdout: LISTING });

        await backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW);

        const [, args, options] = spawn.mock.calls[0] as unknown as [string, string[], { env: NodeJS.ProcessEnv }];
        const dbname = args.find((a) => a.startsWith('--dbname='))!;
        expect(dbname).not.toContain('s3cr');
        expect(dbname).toContain('db.internal:5432/heirloom?sslmode=require');
        expect(options.env.PGPASSWORD).toBe('s3cr@t');
    });

    it('backs up a database with tables but no version marker', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        runs.push({}, { stdout: LISTING });

        await backupBeforeUpgrade({ kind: 'unversioned' }, NOW);

        expect(backups()).toEqual(['pre-upgrade-unversioned-to-v80-20261203T051500Z.dump']);
    });

    it.each([
        ['the current version', { kind: 'versioned', version: 80 } as const],
        ['a first setup', { kind: 'empty' } as const],
    ])('takes no backup for %s', async (_label, stored) => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        expect(await backupBeforeUpgrade(stored, NOW)).toBeNull();
        expect(spawn).not.toHaveBeenCalled();
        expect(backups()).toEqual([]);
    });

    it('skips the backup only when told to, and says so', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        process.env.HEIRLOOM_SKIP_UPGRADE_BACKUP = 'true';
        expect(await backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW)).toBeNull();
        expect(spawn).not.toHaveBeenCalled();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('WITHOUT a backup'));
    });

    it('throws and leaves no file when pg_dump fails', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        runs.push({ code: 1, stderr: 'pg_dump: error: No space left on device\n' });

        await expect(backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW))
            .rejects.toMatchObject({ name: 'PreUpgradeBackupError', message: expect.stringContaining('No space left on device') });
        expect(backups()).toEqual([]);
    });

    it('throws and leaves no file when the backup reads back wrong', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        runs.push({}, { stdout: ';\n; Archive created\n' });

        await expect(backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW))
            .rejects.toMatchObject({ name: 'PreUpgradeBackupError', message: expect.stringContaining('no People table') });
        expect(backups()).toEqual([]);
    });

    it('says pg_dump is missing when it is not installed', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        process.env.PG_BIN_DIR = '/opt/nowhere';
        runs.push({ error: Object.assign(new Error('spawn /opt/nowhere/pg_dump ENOENT'), { code: 'ENOENT', syscall: 'spawn /opt/nowhere/pg_dump', path: '/opt/nowhere/pg_dump' }) });

        await expect(backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW))
            .rejects.toMatchObject({ name: 'PreUpgradeBackupError', message: expect.stringContaining('/opt/nowhere/pg_dump is not installed') });
        expect(spawn.mock.calls[0][0]).toBe('/opt/nowhere/pg_dump');
    });

    it('removes an unfinished backup a killed start left behind', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        mkdirSync(path.join(dataDir, 'backups'));
        writeFileSync(path.join(dataDir, 'backups', 'pre-upgrade-v79-to-v80-20261201T000000Z.dump.partial'), 'half');
        writeFileSync(path.join(dataDir, 'backups', 'pre-upgrade-v78-to-v79-20261101T000000Z.dump'), 'kept');
        runs.push({}, { stdout: LISTING });

        await backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW);

        expect(backups()).toEqual([
            'pre-upgrade-v78-to-v79-20261101T000000Z.dump',
            'pre-upgrade-v79-to-v80-20261203T051500Z.dump',
        ]);
    });

    it('moves a password given as a URL option out of the arguments too', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        process.env.DATABASE_URL = 'postgresql://heirloom@db.internal/heirloom?password=hunter2&sslmode=require';
        runs.push({}, { stdout: LISTING });

        await backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW);

        const [, args, options] = spawn.mock.calls[0] as unknown as [string, string[], { env: NodeJS.ProcessEnv }];
        expect(args.join(' ')).not.toContain('hunter2');
        expect(options.env.PGPASSWORD).toBe('hunter2');
    });

    it('turns a malformed DATABASE_URL into a backup error', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        process.env.DATABASE_URL = 'not a url';
        await expect(backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW))
            .rejects.toMatchObject({ name: 'PreUpgradeBackupError', message: expect.stringContaining('not a valid connection URL') });
    });

    it('only warns in development', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        vi.stubEnv('NODE_ENV', 'development');
        runs.push({ code: 1, stderr: 'pg_dump: error: connection refused\n' });
        expect(await backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW)).toBeNull();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Upgrading anyway in development'));
    });

    it('takes no backup in the desktop server mode', async () => {
        const { backupBeforeUpgrade } = await import('@/lib/db/pre-upgrade-backup');
        process.env.DESKTOP_MODE = 'true';
        expect(await backupBeforeUpgrade({ kind: 'versioned', version: 79 }, NOW)).toBeNull();
        expect(spawn).not.toHaveBeenCalled();
    });
});
