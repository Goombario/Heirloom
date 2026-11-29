/**
 * The hosted media limit is per person (#292, ADR 0055): one allowance across every
 * tree a person owns, and an upload to a shared tree counts against the tree's
 * owner. An admin can change the default and give one person their own limit or no
 * limit on the Admin page's Storage tab (#288); this file only holds the starting
 * default and the wording helpers.
 */

/** The built-in starting default: 500 MB per person (the old 100 MB per tree, times five). */
export const DEFAULT_PERSON_QUOTA_BYTES = 500 * 1024 * 1024;

/**
 * The starting per-person default, read at call time so deployment configuration and
 * tests are not captured when the module is imported. `MEDIA_TREE_QUOTA_BYTES`, the
 * old per-tree setting, now seeds this per-person default; once an admin saves a
 * default on the Storage tab, that wins. Desktop mode has no invented quota: the
 * device's own storage is authoritative there, so this is null.
 */
export function getStartingMediaQuotaBytes(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number | null {
  if (env.DESKTOP_MODE === 'true') return null;

  const raw = env.MEDIA_TREE_QUOTA_BYTES;
  if (!raw) return DEFAULT_PERSON_QUOTA_BYTES;

  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PERSON_QUOTA_BYTES;
}

/** Stable server-side wording for quota-limit upload errors. */
export function formatBytes(bytes: number): string {
  const round = (value: number) => (Number.isInteger(value) ? value : Number(value.toFixed(1)));
  if (bytes >= 1024 * 1024 * 1024) return `${round(bytes / (1024 * 1024 * 1024))}GB`;
  if (bytes >= 1024 * 1024) return `${round(bytes / (1024 * 1024))}MB`;
  if (bytes >= 1024) return `${round(bytes / 1024)}KB`;
  return `${bytes} bytes`;
}
