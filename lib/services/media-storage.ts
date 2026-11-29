import { getMediaStorageUsed } from '@/lib/db/queries/media';
import { resolveTreeScope } from '@/lib/db/queries/trees';
import type { MediaStorageSummary } from '@/lib/data/types';
import { getOwnerQuota } from '@/lib/services/media-quota';

export interface MediaStorageSummaryParams {
  requestedTreeId: number | null;
  requestedOwnerId: number | null;
  currentUserId: number;
}

/**
 * Read the storage summary for one authorized tree. Scope resolution happens
 * exactly once here; the aggregate query receives only the resolved TreeId.
 *
 * On a server the limit is the tree owner's (#292): the numbers are the owner's
 * total over every tree they own against their own limit, which is what an upload
 * to this tree is checked against. On a device there is no limit, and the number
 * is this tree's own media.
 */
export async function getMediaStorageSummaryService(
  params: MediaStorageSummaryParams,
  options: { quotaMode?: 'person' | 'device' } = {},
): Promise<MediaStorageSummary> {
  const scope = await resolveTreeScope(
    { treeId: params.requestedTreeId, ownerId: params.requestedOwnerId },
    params.currentUserId,
  );
  const quota = options.quotaMode === 'device' ? null : await getOwnerQuota(scope.treeId);
  if (!quota) {
    return {
      usedBytes: await getMediaStorageUsed(scope.treeId),
      limitBytes: null,
      remainingBytes: null,
      percentUsed: null,
      quotaMode: 'device',
    };
  }
  const { usedBytes, limitBytes } = quota;
  return {
    usedBytes,
    limitBytes,
    remainingBytes: limitBytes === null ? null : Math.max(0, limitBytes - usedBytes),
    percentUsed: limitBytes === null ? null : (usedBytes / limitBytes) * 100,
    quotaMode: 'person',
    ownerName: quota.ownerName,
    ownerIsYou: quota.ownerId === params.currentUserId,
  };
}
