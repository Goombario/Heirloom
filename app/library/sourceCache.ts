'use client';

/**
 * Cache key, loader and intent prefetch for a library source (the record and its
 * cited-by list). `useSourceEditor` reads and writes through these, so a warmed
 * source opens with no loading state. Mirrors `app/cases/view/caseCache.ts`.
 *
 * Keys are tree+id scoped (null treeId = default tree). Any write clears the
 * whole cache (withCacheInvalidation), so a source always re-reads after an edit.
 */
import type { Source } from '@/lib/db/queries/sources';
import type { CitedByRow } from '@/lib/db/queries/citations';
import { getDataClient } from '@/lib/data';
import { dataCache } from '@/lib/data/cache';
import { sharedLoad } from '@/lib/data/shared-load';

export interface LoadedSource {
    source: Source;
    citedBy: CitedByRow[];
}

const sourceKey = (treeId: number | null, id: number) => `sources:get:${treeId ?? 'default'}:${id}`;

/** Read a source and its cited-by rows and cache them; joins a read already in flight. */
export function loadSource(id: number, treeId: number | null): Promise<LoadedSource> {
    const key = sourceKey(treeId, id);
    return sharedLoad(key, async () => {
        const client = await getDataClient();
        const [source, citedBy] = await Promise.all([
            client.sources.get(id, treeId),
            client.sources.citedBy(id, treeId),
        ]);
        const value = { source, citedBy };
        dataCache.set(key, value);
        return value;
    });
}

/** Synchronous read of a cached source (or undefined). */
export function getCachedSource(id: number | null, treeId: number | null): LoadedSource | undefined {
    return id == null ? undefined : dataCache.get<LoadedSource>(sourceKey(treeId, id));
}

const inFlight = new Set<string>();

/** Warm a source ahead of opening it (hover / focus / touch). Fire-and-forget. */
export function prefetchSource(id: number | null | undefined, treeId?: number | null): void {
    if (!id) return;
    const tid = treeId ?? null;
    const key = sourceKey(tid, id);
    if (dataCache.has(key) || inFlight.has(key)) return;
    inFlight.add(key);
    loadSource(id, tid).catch(() => { /* opens normally */ }).finally(() => inFlight.delete(key));
}
