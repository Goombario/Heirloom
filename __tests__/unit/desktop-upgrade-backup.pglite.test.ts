import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { query, __setTestDb, inspectBackupLogical } from '@/lib/db/connection.pglite';
import { SCHEMA_VERSION } from '@/lib/db/init-schema';
import { getUpgradeStatus, setUpgradeStatus } from '@/lib/db/upgrade-status';

/**
 * The desktop app's backup before a schema upgrade (#355): opening a database
 * from an older release saves a `.hlbak` of it, as it was, through the shell's
 * `save_pre_upgrade_backup` command, and only then upgrades it.
 */

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
// A fake `window` breaks PGlite's own environment checks, so the shell test is mocked.
let desktop = false;
vi.mock('@/lib/desktop', () => ({ isDesktopApp: () => desktop }));

const OLD = 'schema-v77.hlbak';
const OLD_VERSION = 77;
const FIXTURE = path.resolve(process.cwd(), 'test-fixtures', OLD);

/**
 * The upgrade test runs four PGlite steps (load the v77 fixture, upgrade it, write
 * a logical backup, restore that backup). Alone it takes a few seconds, but under
 * `npm run verify`, where the unit tier runs beside both integration tiers, it can
 * pass the suite's 10 s `testTimeout` (#401). It gets its own budget; the suite-wide
 * timeout stays as it is so real hangs elsewhere still fail fast.
 */
const UPGRADE_TEST_TIMEOUT_MS = 30_000;

const open: PGlite[] = [];
async function oldDatabase(): Promise<{ db: PGlite; totals: Record<string, number> }> {
  const { datadir, totals } = await inspectBackupLogical(new Blob([readFileSync(FIXTURE)]));
  const db = await PGlite.create({ loadDataDir: datadir });
  open.push(db);
  return { db, totals: totals as unknown as Record<string, number> };
}

async function storedVersion(db: PGlite): Promise<number> {
  return (await db.query<{ v: number }>('SELECT MAX("Version") AS v FROM "_SchemaMeta"')).rows[0].v;
}

/** Boot `db` through the real lazy gate, which runs the upgrade. */
async function boot(db: PGlite): Promise<void> {
  __setTestDb(db);
  try {
    await query('SELECT 1');
  } finally {
    __setTestDb(null);
  }
}

function asDesktop(on: boolean) {
  desktop = on;
}

beforeEach(() => {
  invoke.mockReset();
  setUpgradeStatus({ state: 'idle' });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  asDesktop(false);
  vi.restoreAllMocks();
  while (open.length) await open.pop()!.close().catch(() => {});
});

describe('desktop backup before a schema upgrade', () => {
  it(`saves the database as it was, then upgrades it (v${OLD_VERSION} → v${SCHEMA_VERSION})`, async () => {
    expect(OLD_VERSION).toBeLessThan(SCHEMA_VERSION);
    asDesktop(true);
    invoke.mockResolvedValue('/home/me/.local/share/com.heirloom.desktop/backups/x.hlbak');
    const { db, totals } = await oldDatabase();

    await boot(db);

    expect(invoke).toHaveBeenCalledTimes(1);
    const [command, bytes, options] = invoke.mock.calls[0] as [string, Uint8Array, { headers: Record<string, string> }];
    expect(command).toBe('save_pre_upgrade_backup');
    expect(options.headers['x-name']).toMatch(new RegExp(`^before-update-v${OLD_VERSION}-to-v${SCHEMA_VERSION}-\\d{4}-\\d{2}-\\d{2}\\.hlbak$`));
    expect(await storedVersion(db)).toBe(SCHEMA_VERSION);

    // The saved file is a backup the previous release can restore: the old version, every row.
    const saved = await inspectBackupLogical(new Blob([bytes as BlobPart]));
    expect(saved.totals).toEqual(totals);
    const restored = await PGlite.create({ loadDataDir: saved.datadir });
    open.push(restored);
    expect(await storedVersion(restored)).toBe(OLD_VERSION);
  }, UPGRADE_TEST_TIMEOUT_MS);

  it('takes no backup when the database is current', async () => {
    asDesktop(true);
    const { db } = await oldDatabase();
    await boot(db);
    invoke.mockClear();

    await boot(db);

    expect(invoke).not.toHaveBeenCalled();
  });

  it('takes no backup in the static site', async () => {
    const { db } = await oldDatabase();
    await boot(db);
    expect(invoke).not.toHaveBeenCalled();
    expect(await storedVersion(db)).toBe(SCHEMA_VERSION);
  });

  it('stops with the "not enough space" card when the disk is full, and changes nothing', async () => {
    asDesktop(true);
    invoke.mockRejectedValue('No space left on device (os error 28)');
    const { db } = await oldDatabase();

    await expect(boot(db)).rejects.toMatchObject({ name: 'UpgradeNoSpaceError' });

    expect(getUpgradeStatus()).toEqual({ state: 'no-space' });
    expect(await storedVersion(db)).toBe(OLD_VERSION);
  });

  it('upgrades anyway after any other failure, and logs it', async () => {
    asDesktop(true);
    invoke.mockRejectedValue('the backup must be sent as bytes');
    const { db } = await oldDatabase();

    await boot(db);

    expect(await storedVersion(db)).toBe(SCHEMA_VERSION);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('updating anyway'), 'the backup must be sent as bytes');
  });
});
