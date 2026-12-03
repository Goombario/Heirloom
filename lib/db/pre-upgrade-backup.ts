import { spawn } from 'child_process';
import { mkdir, readdir, rename, rm, stat } from 'fs/promises';
import path from 'path';
import { getDataDir } from '@/lib/data-dir';
import { SCHEMA_VERSION } from './init-schema';
import type { StoredSchema } from './schema-version';

/**
 * The hosted server's backup before a schema upgrade (#355, ADR 0060).
 *
 * `pg_dump` in custom format to `$DATA_DIR/backups/`, written under a
 * `.partial` name, read back with `pg_restore --list`, and only then given its
 * final name. A failed backup throws `PreUpgradeBackupError`, and the caller
 * doesn't upgrade. Nothing here ever deletes a backup.
 */

/** The backup before an upgrade failed, so the upgrade didn't run. */
class PreUpgradeBackupError extends Error {
    constructor(detail: string) {
        super(
            `Could not back up the database before upgrading it, so it was not upgraded: ${detail}. ` +
            'Fix the cause and restart, or set HEIRLOOM_SKIP_UPGRADE_BACKUP=true to upgrade without a backup.',
        );
        this.name = 'PreUpgradeBackupError';
    }
}

/** Whether starting this build on `stored` upgrades a database that holds data. */
function upgradesExistingData(stored: StoredSchema): boolean {
    if (stored.kind === 'empty') return false;
    if (stored.kind === 'unversioned') return true;
    return stored.version < SCHEMA_VERSION;
}

/** `pg_dump` and `pg_restore` from `PG_BIN_DIR` when it is set, else the PATH. */
function pgTool(name: 'pg_dump' | 'pg_restore'): string {
    const dir = process.env.PG_BIN_DIR;
    return dir ? path.join(dir, name) : name;
}

/**
 * The connection URL without its password, and the password for `PGPASSWORD`,
 * so the password never shows in the process list.
 */
function connectionFor(databaseUrl: string): { dbname: string; env: NodeJS.ProcessEnv } {
    let url: URL;
    let password: string;
    try {
        url = new URL(databaseUrl);
        password = url.searchParams.get('password') ?? decodeURIComponent(url.password);
    } catch {
        throw new PreUpgradeBackupError('DATABASE_URL is not a valid connection URL');
    }
    url.password = '';
    url.searchParams.delete('password');
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (password) env.PGPASSWORD = password;
    return { dbname: url.toString(), env };
}

/** Remove `.partial` files a killed start left behind. Every file there is ours. */
async function removeLeftoverPartials(dir: string): Promise<void> {
    for (const name of await readdir(dir)) {
        if (name.startsWith('pre-upgrade-') && name.endsWith('.partial')) {
            await rm(path.join(dir, name), { force: true }).catch(() => {});
        }
    }
}

interface RunResult { code: number | null; stdout: string; stderr: string }

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<RunResult> {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
        child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
        child.on('error', reject);
        child.on('close', (code) => resolve({ code, stdout, stderr }));
    });
}

function lastLine(text: string): string {
    return text.trim().split('\n').at(-1) ?? '';
}

/** `pre-upgrade-v77-to-v78-20261203T051500Z.dump`; a database with no marker is "unversioned". */
function backupName(stored: StoredSchema, now: Date): string {
    const from = stored.kind === 'versioned' ? `v${stored.version}` : 'unversioned';
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    return `pre-upgrade-${from}-to-v${SCHEMA_VERSION}-${stamp}.dump`;
}

/**
 * Back the database up if starting this build would upgrade data in it.
 * Resolves to the backup's path, or null when no backup was needed or it was
 * skipped on purpose.
 */
export async function backupBeforeUpgrade(stored: StoredSchema, now = new Date()): Promise<string | null> {
    if (!upgradesExistingData(stored)) return null;
    // The legacy desktop server mode keeps its own data; no backup is promised there.
    if (process.env.DESKTOP_MODE === 'true') return null;
    try {
        return await takeBackup(stored, now);
    } catch (err) {
        // `next dev` after a schema bump: say so, but don't block the developer.
        if (process.env.NODE_ENV === 'development' && err instanceof PreUpgradeBackupError) {
            console.warn(`[heirloom] ${err.message} Upgrading anyway in development.`);
            return null;
        }
        throw err;
    }
}

async function takeBackup(stored: StoredSchema, now: Date): Promise<string | null> {
    const from = stored.kind === 'versioned' ? `version ${stored.version}` : 'a version before 1.4.0';
    if (process.env.HEIRLOOM_SKIP_UPGRADE_BACKUP === 'true') {
        console.warn(`[heirloom] Upgrading the database from ${from} to ${SCHEMA_VERSION} WITHOUT a backup (HEIRLOOM_SKIP_UPGRADE_BACKUP=true).`);
        return null;
    }
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new PreUpgradeBackupError('DATABASE_URL is not set');

    const dir = path.join(getDataDir(), 'backups');
    const file = path.join(dir, backupName(stored, now));
    const partial = `${file}.partial`;
    const { dbname, env } = connectionFor(databaseUrl);
    console.log(`[heirloom] Backing up the database before upgrading it from ${from} to ${SCHEMA_VERSION}…`);

    try {
        await mkdir(dir, { recursive: true });
        await removeLeftoverPartials(dir);
        const dump = await run(pgTool('pg_dump'), ['--format=custom', '--no-owner', '--no-privileges', `--file=${partial}`, `--dbname=${dbname}`], env);
        if (dump.code !== 0) throw new PreUpgradeBackupError(`pg_dump failed: ${lastLine(dump.stderr) || `exit code ${dump.code}`}`);
        // Read it back before trusting it, as Drive backup does before pruning (#878).
        const list = await run(pgTool('pg_restore'), ['--list', partial], env);
        if (list.code !== 0) throw new PreUpgradeBackupError(`pg_restore could not read the backup: ${lastLine(list.stderr) || `exit code ${list.code}`}`);
        if (!/TABLE DATA public "?People"? /.test(list.stdout)) throw new PreUpgradeBackupError('the backup has no People table');
        await rename(partial, file);
    } catch (err) {
        await rm(partial, { force: true }).catch(() => {});
        if (err instanceof PreUpgradeBackupError) throw err;
        const e = err as NodeJS.ErrnoException;
        throw new PreUpgradeBackupError(e.code === 'ENOENT' && e.syscall?.startsWith('spawn')
            ? `${e.path ?? 'pg_dump'} is not installed (set PG_BIN_DIR to its folder)`
            : e.message);
    }

    const { size } = await stat(file);
    console.log(`[heirloom] Database backup written to ${file} (${(size / 1024 / 1024).toFixed(1)} MB). It is kept until you delete it.`);
    return file;
}
