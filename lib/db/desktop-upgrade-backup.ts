import { SCHEMA_VERSION } from './init-schema';

/**
 * The desktop app's backup before a schema upgrade (#355). The `.hlbak` goes to
 * `backups/` in the app's own data folder, written by the shell's
 * `save_pre_upgrade_backup` command, never over an existing file. There is no
 * restore command for it: going back means installing the earlier release and
 * using its Restore (docs/desktop-tauri.md). The Tauri module loads on demand.
 */

/** `before-update-v78-to-v79-2026-12-03.hlbak`. */
function preUpgradeBackupName(fromVersion: number, now: Date): string {
  return `before-update-v${fromVersion}-to-v${SCHEMA_VERSION}-${now.toISOString().slice(0, 10)}.hlbak`;
}

/** Save `backup` and resolve to the file's full path. */
export async function savePreUpgradeBackup(backup: Blob, fromVersion: number, now = new Date()): Promise<string> {
  const { invoke } = await import('@tauri-apps/api/core');
  const bytes = new Uint8Array(await backup.arrayBuffer());
  return invoke<string>('save_pre_upgrade_backup', bytes, { headers: { 'x-name': preUpgradeBackupName(fromVersion, now) } });
}
