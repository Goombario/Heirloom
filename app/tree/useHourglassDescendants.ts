'use client';

import { useEffect, useState } from 'react';
import { getDataClient } from '@/lib/data';
import { dataCache } from '@/lib/data/cache';
import { buildTreeCacheKey } from '@/app/components/tree/treeCache';
import type { TreeData, TreeNode } from '@/app/components/tree/types';

/**
 * The hourglass's lower half (#409): the centre person's descendants tree, fetched
 * beside the ancestors tree the page already holds. Shares the tree page's cache,
 * so turning to Descendants later is instant, and fetches again when `version`
 * (bumped after an edit) changes. Null while loading, for another root, or when
 * the hourglass is off.
 */
export function useHourglassDescendants(on: boolean, rootId: number | null, treeId: number | null | undefined, version: unknown): TreeNode | null {
  const [state, setState] = useState<{ key: string; tree: TreeNode } | null>(null);
  const key = on && rootId != null ? buildTreeCacheKey(treeId ?? null, rootId, 'descendants') : null;

  useEffect(() => {
    if (!key || rootId == null) return;
    let live = true;
    const cached = dataCache.get<TreeData>(key);
    if (cached) setState({ key, tree: cached.tree });
    (async () => {
      try {
        const client = await getDataClient();
        const data = await client.tree.get({ id: rootId, mode: 'descendants', treeId });
        if (!live) return;
        dataCache.set(key, data);
        setState({ key, tree: data.tree });
      } catch {
        // Without the lower half the chart still shows the ancestors.
      }
    })();
    return () => { live = false; };
  }, [key, rootId, treeId, version]);

  return state && state.key === key ? state.tree : null;
}
