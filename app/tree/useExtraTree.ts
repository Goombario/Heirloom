'use client';

import { useEffect, useState } from 'react';
import { getDataClient } from '@/lib/data';
import { dataCache } from '@/lib/data/cache';
import { buildTreeCacheKey } from '@/app/components/tree/treeCache';
import type { TreeData, TreeNode } from '@/app/components/tree/types';

/**
 * A second tree for the same person, fetched beside the one the page already
 * holds: the hourglass's lower half (#409, descendants) or the printed pedigree's
 * ancestors while another view is on (#410). Shares the tree page's cache, so
 * turning to that direction later is instant, and fetches again when `version`
 * (bumped after an edit) changes. Null while loading, for another root, or off.
 */
export function useExtraTree(on: boolean, rootId: number | null, treeId: number | null | undefined, mode: 'ancestors' | 'descendants', version: unknown): TreeNode | null {
  const [state, setState] = useState<{ key: string; tree: TreeNode } | null>(null);
  const key = on && rootId != null ? buildTreeCacheKey(treeId ?? null, rootId, mode) : null;

  useEffect(() => {
    if (!key || rootId == null) return;
    let live = true;
    (async () => {
      try {
        const client = await getDataClient();
        const data = await client.tree.get({ id: rootId, mode, treeId });
        if (!live) return;
        dataCache.set(key, data);
        setState({ key, tree: data.tree });
      } catch {
        // Without it the chart still shows what the page holds.
      }
    })();
    return () => { live = false; };
  }, [key, rootId, treeId, mode, version]);

  if (state && state.key === key) return state.tree;
  // Until the fetch answers, what the cache already holds.
  return key ? dataCache.get<TreeData>(key)?.tree ?? null : null;
}
