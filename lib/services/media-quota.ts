import { getOwnerMediaQuota, lockOwnerMediaQuota } from '@/lib/db/queries/media-quota';
import type { Queryable } from '@/lib/db/queries/audit-capture';
import { StorageLimitError } from '@/lib/data/errors';
import { formatBytes, getStartingMediaQuotaBytes } from '@/lib/media/storage-quota';

/**
 * The per-person media limit (#292, ADR 0055): one allowance across every tree a
 * person owns. An upload to a shared tree counts against that tree's owner. The
 * owner's own limit wins, then the default an admin saved, then the starting default
 * (`MEDIA_TREE_QUOTA_BYTES`, else 500 MB). Desktop mode has no quota at all.
 */

export interface OwnerQuota {
    ownerId: number;
    /** The owner's name, or '' when they have none yet: their address is never shown to uploaders. */
    ownerName: string;
    treeName: string;
    usedBytes: number;
    /** Null: no limit (this person's own setting). */
    limitBytes: number | null;
}

/** The limit that applies: their own, none, or the default. */
export function effectiveMediaLimit(
    own: { ownLimitBytes: number | null; unlimited: boolean },
    defaultBytes: number,
): number | null {
    if (own.unlimited) return null;
    return own.ownLimitBytes ?? defaultBytes;
}

/** The default every person without their own limit gets: the saved one, else the starting one. */
export function defaultMediaLimit(storedDefaultBytes: number | null): number | null {
    const starting = getStartingMediaQuotaBytes();
    if (starting === null) return null;
    return storedDefaultBytes ?? starting;
}

/** The tree owner's usage and limit, or null where there is no quota (desktop) or no tree. */
export async function getOwnerQuota(treeId: number, exec?: Queryable): Promise<OwnerQuota | null> {
    if (getStartingMediaQuotaBytes() === null) return null;
    const row = await getOwnerMediaQuota(treeId, exec);
    if (!row) return null;
    const fallback = defaultMediaLimit(row.storedDefaultBytes) as number;
    return {
        ownerId: row.ownerId,
        ownerName: row.ownerName?.trim() || '',
        treeName: row.treeName,
        usedBytes: row.usedBytes,
        limitBytes: effectiveMediaLimit(row, fallback),
    };
}

function limitError(quota: OwnerQuota & { limitBytes: number }, actorId: number | null): StorageLimitError {
    const you = actorId !== null && actorId === quota.ownerId;
    const limit = formatBytes(quota.limitBytes);
    const message = you
        ? `You have used all ${limit} of media space on this server, so this photo can't be added to ${quota.treeName}. Delete some media or ask a server admin to make room.`
        : quota.ownerName
            ? `${quota.ownerName} has used all ${limit} of media space on this server, so this photo can't be added to ${quota.treeName}. Ask ${quota.ownerName.split(/\s+/)[0]} or a server admin to make room.`
            : `The owner of ${quota.treeName} has used all ${limit} of media space on this server, so this photo can't be added. Ask them or a server admin to make room.`;
    return new StorageLimitError(message, {
        usedBytes: quota.usedBytes,
        limitBytes: quota.limitBytes,
        remainingBytes: Math.max(0, quota.limitBytes - quota.usedBytes),
        // Names this tree and its owner only, never their other trees (#292).
        ownerName: quota.ownerName || undefined,
        treeName: quota.treeName,
        ownerIsYou: you,
    });
}

/**
 * The upload gate. Runs inside the caller's transaction, after its tree lock: it
 * takes the owner's quota lock so two uploads to two of one person's trees can't
 * both pass on the old total.
 */
export async function assertOwnerHasRoom(
    treeId: number,
    incomingBytes: number,
    exec: Queryable,
    actorId: number | null,
): Promise<void> {
    if (getStartingMediaQuotaBytes() === null) return;
    const first = await getOwnerMediaQuota(treeId, exec);
    if (!first) return;
    await lockOwnerMediaQuota(first.ownerId, exec);
    // Read again under the lock: the total may have grown while we waited.
    const quota = await getOwnerQuota(treeId, exec);
    if (!quota || quota.limitBytes === null) return;
    if (quota.usedBytes + incomingBytes > quota.limitBytes) {
        throw limitError({ ...quota, limitBytes: quota.limitBytes }, actorId);
    }
}

/** For a failure after the fact (the disk filled mid-write): the owner's numbers, when there is a limit. */
export async function storageLimitErrorFor(treeId: number, actorId: number | null): Promise<StorageLimitError> {
    const quota = await getOwnerQuota(treeId);
    if (!quota || quota.limitBytes === null) {
        return new StorageLimitError('Storage limit reached. Please contact your administrator to free up space.');
    }
    if (quota.usedBytes >= quota.limitBytes) return limitError({ ...quota, limitBytes: quota.limitBytes }, actorId);
    return new StorageLimitError('Storage limit reached. Please contact your administrator to free up space.', {
        usedBytes: quota.usedBytes,
        limitBytes: quota.limitBytes,
        remainingBytes: Math.max(0, quota.limitBytes - quota.usedBytes),
    });
}
