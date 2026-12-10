'use client';

/**
 * Cache key, loader and intent prefetch for a case page. `useCaseDetail` reads
 * and writes through these, so a prefetch warms the entry the page reads
 * synchronously: a warmed case paints with no skeleton, and Back to a case is
 * instant. Mirrors `app/families/view/familyCache.ts`.
 *
 * Keys are tree+id scoped (null treeId = default tree). Any write clears the
 * whole cache (withCacheInvalidation), so a case always re-reads after an edit.
 */
import type { CaseWithRelations } from '@/lib/db/schema';
import { getDataClient } from '@/lib/data';
import { dataCache } from '@/lib/data/cache';
import { sharedLoad } from '@/lib/data/shared-load';

export const caseKey = (treeId: number | null, id: string | number) => `cases:get:${treeId ?? 'default'}:${id}`;

/** Read a case and cache it; joins a prefetch of the same case still in flight. */
export function loadCase(id: number, treeId: number | null): Promise<CaseWithRelations> {
    const key = caseKey(treeId, id);
    return sharedLoad(key, async () => {
        const client = await getDataClient();
        const value = await client.cases.get(id, treeId);
        dataCache.set(key, value);
        return value;
    });
}

/** Synchronous read of a cached case (or undefined). */
export function getCachedCase(id: string | number, treeId: number | null): CaseWithRelations | undefined {
    return dataCache.get<CaseWithRelations>(caseKey(treeId, id));
}

const inFlight = new Set<string>();

/**
 * Warm a case ahead of navigation (hover / focus / touch). No-op when it is
 * already cached or loading. Fire-and-forget: a failure just means the page
 * loads normally.
 */
export function prefetchCase(id: number | null | undefined, treeId?: number | null): void {
    if (!id) return;
    const tid = treeId ?? null;
    const key = caseKey(tid, id);
    if (dataCache.has(key) || inFlight.has(key)) return;
    inFlight.add(key);
    loadCase(id, tid).catch(() => { /* the page loads normally */ }).finally(() => inFlight.delete(key));
}
