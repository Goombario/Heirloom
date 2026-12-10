'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTreeExport } from '@/app/components/tree/useTreeExport';
import { TreeData, TreeNode, FocusTrees } from '@/app/components/tree/types';
import { treeDepth, focusMaxDepth, pruneTreeDepth, pruneFocusDepth } from '@/lib/tree/pruneDepth';
import { TREE_ORIENTATIONS, type TreeOrientation } from '@/lib/tree/geometry';
import { useTree } from '@/app/contexts/TreeContext';
import { getDataClient } from '@/lib/data';
import { dataCache } from '@/lib/data/cache';
import { buildTreeCacheKey, parseTreeMode } from '@/app/components/tree/treeCache';
import { errorToastKey } from '@/lib/utils/data-error';
import { NotFoundError } from '@/lib/data/errors';
import { bestModeFor, keepModeFor, type TreeMode } from './tree-page-helpers';
import { useDocumentScrollLock } from '@/app/hooks/useDocumentScrollLock';
import { useTranslations } from 'next-intl';
import { useErrorToast } from '@/app/components/useErrorToast';
import { useDocumentTitle } from '@/app/hooks/useDocumentTitle';
import { TREE_CHARTS, type TreeChart } from './useTreeDisplayPrefs';

/** The chart a URL names, or null when it names none (older links). */
function parseTreeChart(value: string | null): TreeChart | null {
    return (TREE_CHARTS as readonly string[]).includes(value ?? '') ? value as TreeChart : null;
}

/** Every chart but the card tree draws ancestors only (#376, #409, #410). */
const lockFor = (chart: TreeChart): TreeMode | undefined => (chart === 'tree' ? undefined : 'ancestors');

/**
 * The tree page's data. `chart` is in the URL beside the root and the view, so
 * Back returns to the chart as well as the person (a chart's own load is pinned
 * to ancestors); a URL naming a chart hands it to `onUrlChart`.
 */
export function useTreeData({ chart, onUrlChart }: { chart: TreeChart; onUrlChart: (chart: TreeChart) => void }) {
    const { activeTreeId, currentUserId } = useTree();
    const tCommon = useTranslations('common');
    const { redirectIfUnauthorized } = useErrorToast();
    const [treeData, setTreeData] = useState<TreeData | null>(null);
    const [loading, setLoading] = useState(true);
    const [isSavingTree, setIsSavingTree] = useState(false);
    const [fitViewVersion, setFitViewVersion] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [selectedRootId, setSelectedRootId] = useState<number | null>(null);
    const [mode, setMode] = useState<TreeMode>('descendants');
    const [selectedPersonId, setSelectedPersonId] = useState<number | null>(null);
    // Generation-depth limit. null = show all generations (the default). Reset
    // whenever the tree identity (root or mode) changes.
    const [depth, setDepthState] = useState<number | null>(null);
    // The Layout: Vertical picture ('vertical', the saved value from before the
    // compact card), Vertical compact (#379) or Horizontal bars. Persisted like
    // other tree prefs.
    const [orientation, setOrientationState] = useState<TreeOrientation>('vertical');
    // DEBUG (horizontal bar review aid — dev-only rail control): tune the zoom
    // threshold at which bars go name-only.
    const [barZoomThreshold, setBarZoomThreshold] = useState(0.6);

    const searchParams = useSearchParams();

    // Lock page scroll while on the tree page (prevents iOS Safari bounce/overscroll).
    useDocumentScrollLock(true, { overscrollBehavior: 'none', restoreScroll: false });

    // Restore persisted orientation on mount.
    useEffect(() => {
        const saved = localStorage.getItem('tree:orientation');
        if ((TREE_ORIENTATIONS as readonly string[]).includes(saved ?? '')) setOrientationState(saved as TreeOrientation);
    }, []);

    const setOrientation = useCallback((o: TreeOrientation) => {
        setOrientationState(o);
        localStorage.setItem('tree:orientation', o);
        setFitViewVersion((v) => v + 1); // reframe — each card size has a different extent
    }, []);

    const { exportAsJPEG, captureTree, exportWith, isExporting, setReactFlowInstance, containerRef } = useTreeExport();

    // A chart that draws one direction only (the fan chart, #376) pins every load
    // to it, whatever the URL, the saved view or the server's suggestion says.
    const chartRef = useRef(chart);
    chartRef.current = chart;
    const onUrlChartRef = useRef(onUrlChart);
    onUrlChartRef.current = onUrlChart;

    const lastLoadKeyRef = useRef<string | null>(null);
    const loadGenerationRef = useRef(0);

    const loadTree = useCallback(async (rootId?: number, viewMode?: TreeMode, options?: { silent?: boolean }) => {
        const generation = ++loadGenerationRef.current;
        const silent = options?.silent ?? false;
        const lock = lockFor(chartRef.current);
        if (lock) viewMode = lock;
        const modeParam = viewMode || mode;

        const cacheKey = (rootId != null && viewMode !== undefined)
            ? buildTreeCacheKey(activeTreeId, rootId, viewMode)
            : null;
        const cached = (!silent && cacheKey) ? dataCache.get<TreeData>(cacheKey) : undefined;
        const haveCache = cached !== undefined;

        if (haveCache) {
            setTreeData(cached);
            setSelectedRootId(cached.currentRootId);
            setMode(cached.currentMode);
            lastLoadKeyRef.current = `${activeTreeId}:${cached.currentRootId}:${cached.currentMode}`;
            setError(null);
            setLoading(false);
            setFitViewVersion((v) => v + 1);
        } else if (silent) {
            setIsSavingTree(true);
            setError(null);
        } else {
            setLoading(true);
            setError(null);
            // A cache miss is a new tree/root/mode boundary. Hide the old
            // tree immediately so it cannot remain actionable while the
            // requested tree is loading. Same-key revalidation normally
            // hits the cache above and intentionally keeps stale data.
            setTreeData(null);
            // Keep the requested identity available to retry(). For an
            // explicit navigation this is the new root; an initial/default
            // load has no root to retain.
            setSelectedRootId(rootId ?? null);
            setMode(modeParam);
            setSelectedPersonId(null);
        }

        try {
            const client = await getDataClient();
            if (loadGenerationRef.current !== generation) return;
            const data = await client.tree.get({ id: rootId, mode: modeParam, treeId: activeTreeId });
            if (loadGenerationRef.current !== generation) return;
            setSelectedRootId(data.currentRootId);

            let resolvedMode = data.currentMode;
            if (viewMode === undefined && data.suggestedMode && data.suggestedMode !== modeParam) {
                resolvedMode = data.suggestedMode;
                setMode(data.suggestedMode);
                lastLoadKeyRef.current = `${activeTreeId}:${data.currentRootId}:${data.suggestedMode}`;
                try {
                    const reloadData = await client.tree.get({ id: data.currentRootId, mode: data.suggestedMode, treeId: activeTreeId });
                    if (loadGenerationRef.current !== generation) return;
                    setTreeData(reloadData);
                    dataCache.set(buildTreeCacheKey(activeTreeId, data.currentRootId, data.suggestedMode), reloadData);
                } catch (reloadError) {
                    if (loadGenerationRef.current !== generation) return;
                    if (redirectIfUnauthorized(reloadError)) return;
                    // The initial tree response is a valid fallback when the
                    // suggested-mode refinement fails; keep that established
                    // behavior rather than turning an optional refinement into
                    // a blocking load failure.
                    setTreeData(data);
                }
            } else {
                setTreeData(data);
                setMode(data.currentMode);
                lastLoadKeyRef.current = `${activeTreeId}:${data.currentRootId}:${data.currentMode}`;
                dataCache.set(buildTreeCacheKey(activeTreeId, data.currentRootId, data.currentMode), data);
            }

            if (data.currentRootId) {
                localStorage.setItem('selectedRootPerson', data.currentRootId.toString());
                localStorage.setItem('selectedRootMode', resolvedMode);
            }

            if (!silent && !haveCache) {
                setFitViewVersion((v) => v + 1);
            }
        } catch (err) {
            if (loadGenerationRef.current !== generation) return;
            if (redirectIfUnauthorized(err)) return;
            if (err instanceof NotFoundError) {
                if (haveCache) return;
                setTreeData(null);
                return;
            }
            // A failed revalidation keeps the current/cached tree visible while
            // exposing a translated error for the canvas to render and retry.
            setError(tCommon(errorToastKey(err)));
        } finally {
            if (loadGenerationRef.current !== generation) return;
            if (silent) {
                setIsSavingTree(false);
            } else if (!haveCache) {
                setLoading(false);
            }
        }
    }, [mode, activeTreeId, redirectIfUnauthorized, tCommon]);

    // Keep a ref to the latest loadTree so the mount effect doesn't re-fire when
    // loadTree is recreated due to mode changes.
    const loadTreeRef = useRef(loadTree);
    loadTreeRef.current = loadTree;

    // Load tree on mount - priority: URL param > localStorage > default
    useEffect(() => {
        if (currentUserId !== null) {
            const urlRootId = searchParams.get('rootId');
            const urlMode = parseTreeMode(searchParams.get('mode'));
            // The URL's chart wins over the saved one (a link, or Back to an entry on another
            // chart); it is set before loading, so the load is pinned right.
            const urlChart = parseTreeChart(searchParams.get('chart'));
            if (urlChart) {
                chartRef.current = urlChart;
                onUrlChartRef.current(urlChart);
            }
            const requestedKey = (urlRootId && urlMode) ? `${activeTreeId}:${urlRootId}:${urlMode}` : null;
            if (requestedKey && requestedKey === lastLoadKeyRef.current) return;
            if (urlRootId) {
                loadTreeRef.current(parseInt(urlRootId, 10), urlMode ?? undefined);
            } else {
                const savedRootId = localStorage.getItem('selectedRootPerson');
                const restoredMode = parseTreeMode(localStorage.getItem('selectedRootMode'));
                if (savedRootId) {
                    loadTreeRef.current(parseInt(savedRootId, 10), urlMode ?? restoredMode ?? undefined);
                } else {
                    loadTreeRef.current(undefined, urlMode ?? undefined);
                }
            }
        }
    }, [searchParams, activeTreeId, currentUserId]);

    const tNav = useTranslations('nav');
    const titleRoot = treeData?.allPeople.find(p => p.id === treeData.currentRootId);
    useDocumentTitle(treeData ? (titleRoot?.name ?? tNav('tree')) : null);

    // Reflect the resolved root, view mode and chart in the URL.
    useEffect(() => {
        const rootId = treeData?.currentRootId;
        if (rootId == null) return;
        const params = new URLSearchParams(window.location.search);
        if (params.get('rootId') !== String(rootId) || params.get('mode') !== mode || params.get('chart') !== chart) {
            params.set('rootId', String(rootId));
            params.set('mode', mode);
            params.set('chart', chart);
            window.history.replaceState(null, '', `/tree?${params.toString()}`);
        }
    }, [treeData, mode, chart]);

    /**
     * Re-root / change direction without router.push. In the prod build, router.push to the same
     * /tree pathname with only a query change is a no-op when /tree was the hard-load entry, so we
     * load directly and sync the URL via the history API. lastLoadKeyRef is set synchronously so
     * the searchParams effect (Next feeds pushState into useSearchParams) no-ops.
     *
     * The state passed is null, not `window.history.state`: Next's patched pushState
     * passes a state that already carries its `__NA` mark straight through without
     * moving its own URL, so useSearchParams kept the previous entry's search and
     * the first Back (to that same search) changed nothing.
     *
     * `nextChart` switches chart in the same history step (the caller sets it too).
     */
    const navigateTree = useCallback(
        (rootId: number, viewMode: TreeMode, nextChart?: TreeChart) => {
            if (nextChart) chartRef.current = nextChart;
            const lock = lockFor(chartRef.current);
            const resolved = lock ?? viewMode;
            lastLoadKeyRef.current = `${activeTreeId}:${rootId}:${resolved}`;
            window.history.pushState(null, '', `/tree?rootId=${rootId}&mode=${resolved}&chart=${chartRef.current}`);
            loadTree(rootId, resolved);
        },
        [activeTreeId, loadTree],
    );

    /**
     * Re-root the tree to a person, closing the sidebar. Search and the sidebar's
     * Focus person pick the best view; a canvas double-click keeps the current one
     * when it can (#308).
     */
    const selectPerson = useCallback((personId: number, opts?: { keepMode?: boolean }) => {
        setSelectedPersonId(null);
        localStorage.setItem('selectedRootPerson', personId.toString());
        const info = treeData?.allPeople?.find(p => p.id === personId);
        navigateTree(personId, opts?.keepMode ? keepModeFor(mode, info) : bestModeFor(info));
    }, [treeData, navigateTree, mode]);

    const handlePersonClick = useCallback((id: number) => {
        setSelectedPersonId(id);
    }, []);

    const handleSidebarDataChanged = useCallback(() => {
        if (selectedRootId) loadTree(selectedRootId, mode, { silent: true });
    }, [selectedRootId, mode, loadTree]);

    function handleModeChange(newMode: TreeMode) {
        if (newMode !== mode && selectedRootId) {
            navigateTree(selectedRootId, newMode);
        }
    }

    function handleExport() {
        if (selectedRootId) exportAsJPEG(selectedRootId);
    }

    const retry = useCallback(() => {
        void loadTree(selectedRootId ?? undefined, mode);
    }, [loadTree, selectedRootId, mode]);

    // --- Generation-depth control -------------------------------------------
    // Loading a different root or switching direction is a fresh tree; go back
    // to "show all" so the depth limit never carries over to an unrelated view.
    useEffect(() => { setDepthState(null); }, [selectedRootId, mode]);

    // The tree's natural extent — drives the slider maximum ("all gens").
    const maxDepth = useMemo(() => {
        if (!treeData) return 0;
        if (mode === 'focus' && treeData.focusTrees) return focusMaxDepth(treeData.focusTrees);
        return treeDepth(treeData.tree);
    }, [treeData, mode]);

    // -1 means "no pruning" (helpers return the input by identity, so the layout
    // memo is not invalidated when showing everything).
    const effectiveDepth = depth == null || depth >= maxDepth ? -1 : depth;

    const displayTree = useMemo<TreeNode | null>(
        () => (treeData ? pruneTreeDepth(treeData.tree, effectiveDepth) : null),
        [treeData, effectiveDepth],
    );
    const displayFocusTrees = useMemo<FocusTrees | undefined>(
        () => (treeData?.focusTrees ? pruneFocusDepth(treeData.focusTrees, effectiveDepth) : undefined),
        [treeData, effectiveDepth],
    );

    // Commit a new depth (called on slider release) and re-fit the canvas so the
    // now-larger/smaller tree is reframed. Snapping to maxDepth means "all".
    const setDepth = useCallback((value: number) => {
        setDepthState(value >= maxDepth ? null : Math.max(1, value));
        setFitViewVersion((v) => v + 1);
    }, [maxDepth]);

    // Re-frame the canvas for a layout change that leaves the data alone (the
    // Display menu's Arrangement): the new layout has a different extent.
    const refit = useCallback(() => setFitViewVersion((v) => v + 1), []);

    return {
        treeData,
        loading,
        error,
        retry,
        isSavingTree,
        fitViewVersion,
        selectedRootId,
        mode,
        selectedPersonId,
        setSelectedPersonId,
        selectPerson,
        navigateTree,
        handlePersonClick,
        handleSidebarDataChanged,
        handleModeChange,
        handleExport,
        exportWith,
        captureTree,
        isExporting,
        setReactFlowInstance,
        containerRef,
        // Depth control
        displayTree,
        displayFocusTrees,
        depth: depth ?? maxDepth,
        maxDepth,
        setDepth,
        refit,
        // Orientation control
        orientation,
        setOrientation,
        // DEBUG bar-review controls
        barZoomThreshold,
        setBarZoomThreshold,
    };
}
