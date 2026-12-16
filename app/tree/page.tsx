'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TreeFlowInstance } from '@/app/components/tree/types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import PersonSidebar from '@/app/components/tree/PersonSidebar';
import { useTree } from '@/app/contexts/TreeContext';
import { useLoadPhase } from '@/app/components/useLoadPhase';
import { Button, Card, InlineDataError, PageShell, showErrorToast, showSuccessToast } from '@/app/components/ui';
import { Plus } from '@/lib/icons';
import { useTreeData } from './useTreeData';
import { useTreeSearch } from './useTreeSearch';
import { useTreeDisplayPrefs } from './useTreeDisplayPrefs';
import { useUnsavedChangesGuard } from '@/app/components/UnsavedChangesProvider';
import { TreeHeader } from './TreeHeader';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import type { TreeDisplayProps } from './TreeDisplayControls';
import { TreeOverlays } from './TreeOverlays';
import type { TreeRootFace } from './TreeControlBar';
import { findDrawnPerson, keepModeFor } from './tree-page-helpers';
import type { TreeChart } from './useTreeDisplayPrefs';
import type { PersonMenuRequest } from '@/app/components/tree/usePersonMenuGestures';
import { TreePersonMenu, type TreePersonMenuActions } from './TreePersonMenu';
import { READABLE_ZOOM } from '@/lib/tree/fitView';
import { openQuickAdd } from '@/app/components/QuickAddHost';
import { useTreeRelate } from './useTreeRelate';
import { TreeRelateCard, TreeRelateHint } from './TreeRelateCard';
import { drawnPeople } from '@/lib/tree/relate';
import { GapParentFinder, type GapPick } from './GapParentFinder';
import { RelativeFinder, type RelativePick } from './RelativeFinder';
import type { FanChartHandle } from '@/app/components/tree/FanChart';
import { FAN_DEFAULT_GENERATIONS, FAN_DEFAULT_GENERATIONS_PHONE, FAN_HALF_SWEEP, ringRadii } from '@/lib/tree/fan';
import { HOURGLASS_DOWN_DEFAULT, HOURGLASS_DOWN_DEFAULT_PHONE, HOURGLASS_UP_DEFAULT, layoutHourglass } from '@/lib/tree/hourglass';
import { useExtraTree } from './useExtraTree';
import { useActiveTreeName } from '@/app/hooks/useActiveTreeName';
import { usePedigreeFacts } from './usePedigreeFacts';
import type { PedigreeChartHandle } from '@/app/components/tree/PedigreeChart';
import { PEDIGREE_DEFAULT_GENERATIONS, PEDIGREE_DEFAULT_GENERATIONS_PHONE, pedigreeGenerationLimit } from '@/lib/tree/pedigree';
import { TreePrintDialog, type TreePrintView } from './TreePrintDialog';
import { useFanFacts } from './useFanFacts';
import { FanPanelNote } from './FanPanelNote';

const FanChart = dynamic(() => import('@/app/components/tree/FanChart'), { ssr: false });
const PedigreeChart = dynamic(() => import('@/app/components/tree/PedigreeChart'), { ssr: false });

const TreeVisualization = dynamic(() => import('@/app/components/tree/TreeVisualization'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-full">
      <div className="skeleton tree-canvas-skeleton w-full h-full" aria-hidden="true" />
    </div>
  ),
});

function TreePageContent() {
  const { activePermission } = useTree();
  const t = useTranslations('treeView');
  const tCommon = useTranslations('common');
  const isMobile = useIsMobile();
  const {
    colorblindMode, setColorblindMode, showAgeIndicator, setShowAgeIndicator, showStatusMark, setShowStatusMark,
    secondNameType, setSecondNameType, underName, setUnderName, spacing, setSpacing, arrangement, setArrangement,
    showGaps, setShowGaps, stepFamilies, setStepFamilies, stepChildren, setStepChildren, mutePartners, setMutePartners,
    chart, setChart, fanShape, setFanShape, fanGenerations: storedFanGenerations, setFanGenerations, fanColour, setFanColour, fanYears, setFanYears, fanSweep, setFanSweep,
    hourglassUp: storedHourglassUp, setHourglassUp, hourglassDown: storedHourglassDown, setHourglassDown,
    pedigreeGenerations: storedPedigreeGenerations, setPedigreeGenerations, pedigreeBoxes, setPedigreeBoxes, pedigreeNumbers, setPedigreeNumbers,
  } = useTreeDisplayPrefs();
  // The ring charts (#376, #409) draw the ancestors tree as a fan; the hourglass adds descendants under it.
  const hourglass = chart === 'hourglass';
  const fan = chart === 'fan' || hourglass;
  // The pedigree (#410) draws the same ancestors tree as boxes.
  const pedigree = chart === 'pedigree';
  // Every chart but the tree: centred on one person, ancestors loaded, double-click re-centres.
  const centred = chart !== 'tree';
  const data = useTreeData({ chart, onUrlChart: setChart });
  const {
    treeData, loading, error, retry, mode, selectedRootId, selectedPersonId, isSavingTree,
    isExporting, fitViewVersion, containerRef, selectPerson, setSelectedPersonId,
    handlePersonClick, navigateTree, handleSidebarDataChanged, handleModeChange, handleExport, exportWith, captureTree, setReactFlowInstance,
    displayTree, displayFocusTrees, depth, maxDepth, setDepth, refit,
    orientation, setOrientation,
    barZoomThreshold, setBarZoomThreshold,
  } = data;
  // Focus view is vertical-only (Phase 1). useTreeData also commits 'vertical' to the
  // stored preference on entering focus; this guard covers the render before that
  // effect lands, so the canvas never flashes bars.
  // Every action that replaces the sidebar/focused person (search, canvas
  // double-click, and the sidebar's Focus person button) comes through this
  // one callback. The sidebar editor is registered in the shared provider, so
  // this produces one prompt and leaves the current draft intact on cancel.
  const { guardNavigation } = useUnsavedChangesGuard(false);
  const guardedPersonSelect = useCallback((personId: number) => {
    if (!guardNavigation()) return false;
    selectPerson(personId);
    return true;
  }, [guardNavigation, selectPerson]);
  // Editors can click an empty pedigree slot to add that parent (#305).
  const canAddParent = activePermission != null && activePermission !== 'view';
  const [gapPick, setGapPick] = useState<GapPick | null>(null);
  const onAddParent = useCallback((gap: GapPick['gap'], anchor: GapPick['anchor']) => {
    if (!guardNavigation()) return;
    setGapPick({ gap, anchor });
  }, [guardNavigation]);
  // A canvas double-click re-roots in the view you are already in (#308).
  const guardedPersonDoubleClick = useCallback((personId: number) => {
    if (!guardNavigation()) return;
    selectPerson(personId, { keepMode: true });
  }, [guardNavigation, selectPerson]);
  // The way past the start person's edge of the chart (#367).
  const chartEdge = useMemo(() => (treeData ? {
    rootId: treeData.currentRootId,
    rootName: treeData.tree.name,
    parentFamilies: treeData.rootParentFamilies ?? [],
    children: treeData.rootChildren ?? [],
  } : undefined), [treeData]);
  // "How are they related?" (#256): Shift-click, or the panel's button then a click.
  // Desktop only: the phone tree has no panel button and no Shift key.
  const { activeTreeId } = useTree();
  const treeName = useActiveTreeName();
  const relating = useTreeRelate({ panelId: selectedPersonId, treeId: activeTreeId });
  // The fan's research views (#394): fetched only while one is on, again after edits.
  const [factsVersion, setFactsVersion] = useState(0);
  const fanFacts = useFanFacts(fan ? fanColour : 'lines', activeTreeId, factsVersion);
  const onTreeEdited = useCallback(() => { handleSidebarDataChanged(); setFactsVersion((v) => v + 1); }, [handleSidebarDataChanged]);
  // A card click. Stable for the canvas: `relating` is a new object on every
  // render and its click handler changes with the open person, so a plain
  // useCallback handed every card new data on each click, re-rendering the whole
  // chart before the panel opened. The ref keeps the latest handler.
  const sidebarSelectRef = useRef<(personId: number, opts?: { shift?: boolean }) => void>(() => {});
  useEffect(() => {
    sidebarSelectRef.current = (personId, opts) => {
      if (!isMobile && relating.onCardClick(personId, !!opts?.shift)) return;
      if (!guardNavigation()) return;
      handlePersonClick(personId);
    };
  });
  const guardedSidebarSelect = useCallback((personId: number, opts?: { shift?: boolean }) => sidebarSelectRef.current(personId, opts), []);
  // A person card's menu (#257): right-click, the context-menu key, or a long press.
  const router = useRouter();
  const tMenu = useTranslations('treePersonMenu');
  const canEdit = activePermission != null && activePermission !== 'view';
  const [menu, setMenu] = useState<PersonMenuRequest | null>(null);
  const [relativePick, setRelativePick] = useState<RelativePick | null>(null);
  const closeRelative = useCallback(() => setRelativePick(null), []);
  const [focusNameKey, setFocusNameKey] = useState(0);
  // Focus view's tree is only the paternal chain, so the people search every drawn tree.
  const ft = treeData?.focusTrees;
  const drawnRoots = [treeData?.tree, ft?.center, ft && ft.stage === 'D' ? ft.left : null, ft && ft.stage === 'D' ? ft.right : null];
  const menuPerson = menu ? findDrawnPerson(drawnRoots, menu.personId) : null;
  // On the fan chart Focus here re-centres the fan (not for its centre person), and there is no Check relation.
  const menuActions = (id: number): TreePersonMenuActions => ({
    open: () => { if (guardNavigation()) router.push(`/people/view?id=${id}`); },
    focus: !centred ? () => { guardedPersonSelect(id); } : id !== treeData?.tree.id ? () => fanRecentre(id) : undefined,
    relate: isMobile || centred ? undefined : () => relating.startPicking(id),
    quickEdit: canEdit ? () => {
      if (!guardNavigation()) return;
      if (selectedPersonId !== id) handlePersonClick(id);
      setFocusNameKey((n) => n + 1);
    } : undefined,
    // The finder opens at the card, so the reader stays on the tree (#336).
    addRelative: canEdit && menu ? (role) => { if (guardNavigation()) setRelativePick({ personId: id, role, anchor: menu.card }); } : undefined,
    report: () => { if (guardNavigation()) router.push(`/reports?kind=person&id=${id}`); },
    copyLink: () => {
      const url = `${window.location.origin}/people/view?id=${id}`;
      if (!navigator.clipboard) { showErrorToast(tMenu('link_copy_failed')); return; }
      void navigator.clipboard.writeText(url).then(
        () => showSuccessToast(tMenu('link_copied')),
        () => showErrorToast(tMenu('link_copy_failed')),
      );
    },
  });
  const search = useTreeSearch(treeData?.allPeople, guardedPersonSelect);
  const { setShowDropdown } = search;

  // The fan chart (#376): ancestors only. Every load is pinned to Ancestors while
  // it is on (useTreeData's lockMode); turning it on moves the current person there.
  const fanGenerations = storedFanGenerations ?? (isMobile ? FAN_DEFAULT_GENERATIONS_PHONE : FAN_DEFAULT_GENERATIONS);
  // The hourglass (#409): the fan's half circle above, the descendants below, each with its own Generations.
  const hourglassUp = storedHourglassUp ?? HOURGLASS_UP_DEFAULT;
  const hourglassDown = storedHourglassDown ?? (isMobile ? HOURGLASS_DOWN_DEFAULT_PHONE : HOURGLASS_DOWN_DEFAULT);
  const descendants = useExtraTree(hourglass, selectedRootId, activeTreeId, 'descendants', factsVersion);
  // The slider stops where the start person's known line does (at most 7), and the chart with it;
  // the stored choice is kept for a person with a longer line.
  const pedigreeLimit = useMemo(() => (pedigree && mode === 'ancestors' && treeData ? pedigreeGenerationLimit(treeData.tree, { gaps: canAddParent && showGaps }) : undefined), [pedigree, mode, treeData, canAddParent, showGaps]);
  const pedigreeGenerations = Math.min(storedPedigreeGenerations ?? (isMobile ? PEDIGREE_DEFAULT_GENERATIONS_PHONE : PEDIGREE_DEFAULT_GENERATIONS), pedigreeLimit ?? Infinity);
  const pedigreeFacts = usePedigreeFacts(pedigree && pedigreeBoxes === 'full' && !isMobile, activeTreeId, factsVersion);
  const pedigreeRef = useRef<PedigreeChartHandle>(null);
  const hourglassBelow = useMemo(() => (hourglass && descendants ? layoutHourglass(descendants, {
    generations: hourglassDown,
    core: ringRadii(1)[1],
    pillText: (s) => (s.marriageYear ? t('hourglass_with_married', { name: s.name, year: s.marriageYear }) : t('hourglass_with', { name: s.name })),
  }) : null), [hourglass, descendants, hourglassDown, t]);
  const centreLabel = hourglass ? t('hourglass_centre_here') : pedigree ? t('pedigree_centre_here') : t('fan_centre_here');
  const fanRef = useRef<FanChartHandle>(null);
  const [fanFitVersion, setFanFitVersion] = useState(0);
  useEffect(() => {
    if (centred && treeData && mode !== 'ancestors' && selectedRootId != null) handleModeChange('ancestors');
  });
  // Double-click, or the panel's "Centre the fan here": the fan redraws around them.
  const fanRecentre = useCallback((personId: number) => {
    if (!guardNavigation()) return;
    setSelectedPersonId(null);
    navigateTree(personId, 'ancestors');
  }, [guardNavigation, setSelectedPersonId, navigateTree]);
  const exportCurrent = () => {
    const handle = pedigree ? pedigreeRef.current : fan ? fanRef.current : null;
    if (handle && selectedRootId != null) void exportWith(() => handle.exportJpeg(), selectedRootId);
    else if (!centred) handleExport();
  };

  // PDF or print (#410 X1): the pedigree from the ancestors tree (fetched when
  // another direction is on), or the chart on screen as one fitted sheet.
  const [printOpen, setPrintOpen] = useState(false);
  const printAncestors = useExtraTree(printOpen && mode !== 'ancestors', selectedRootId, activeTreeId, 'ancestors', factsVersion);
  const printRoot = mode === 'ancestors' ? treeData?.tree ?? null : printAncestors;
  const printView = useMemo((): TreePrintView | null => {
    if (pedigree || !treeData) return null;
    const name = treeData.tree.name;
    if (fan) {
      const handle = fanRef;
      return {
        label: t(`chart_${chart}`),
        title: hourglass ? t('print_family_of', { name }) : t('print_ancestors_of', { name }),
        capture: () => (handle.current ? handle.current.exportJpeg() : Promise.reject(new Error('Fan chart not mounted'))),
      };
    }
    const title = mode === 'descendants' ? t('print_descendants_of', { name }) : mode === 'ancestors' ? t('print_ancestors_of', { name }) : t('print_family_of', { name });
    return { label: t('chart_tree'), title, capture: captureTree };
  }, [pedigree, fan, hourglass, chart, mode, treeData, t, captureTree]);

  const phase = useLoadPhase(loading);

  // Bring into view (#71): move the canvas back to the root person, at no less than
  // a readable zoom, without refetching or laying the tree out again.
  const flowRef = useRef<TreeFlowInstance | null>(null);
  const onFlowReady = useCallback((instance: TreeFlowInstance) => {
    flowRef.current = instance;
    setReactFlowInstance(instance);
  }, [setReactFlowInstance]);
  const bringIntoView = useCallback(() => {
    if (centred) { setFanFitVersion((v) => v + 1); return; }
    const flow = flowRef.current;
    if (!flow || selectedRootId == null) return;
    const node = flow.getNodes().find((n) => (n.data as { person?: { id?: number } } | undefined)?.person?.id === selectedRootId);
    if (!node) return;
    const inner = flow.getInternalNode(node.id);
    const x = (inner?.internals.positionAbsolute.x ?? node.position.x) + (node.measured?.width ?? 0) / 2;
    const y = (inner?.internals.positionAbsolute.y ?? node.position.y) + (node.measured?.height ?? 0) / 2;
    flow.setCenter(x, y, { zoom: Math.max(flow.getZoom(), READABLE_ZOOM), duration: 300 });
  }, [selectedRootId, centred]);

  const currentPersonInfo = treeData?.allPeople?.find(p => p.id === selectedRootId);
  // A chart switch is a history step, so Back returns to the chart before. Going to
  // the card tree, the person keeps the chart's Ancestors only when they have parents:
  // the start of a line has no ancestors view to show (bestModeFor picks theirs).
  const changeChart = (next: TreeChart) => {
    if (next === chart) return;
    setChart(next);
    if (selectedRootId == null) return;
    const nextMode = next === 'tree' ? keepModeFor(mode, currentPersonInfo) : 'ancestors';
    navigateTree(selectedRootId, nextMode, next);
  };
  const allPeople = treeData?.allPeople;
  const nameOf = useCallback((id: number) => allPeople?.find((p) => p.id === id)?.name ?? '', [allPeople]);
  const drawn = useMemo(() => drawnPeople(displayFocusTrees ?? displayTree ?? treeData?.tree), [displayFocusTrees, displayTree, treeData]);
  const rootFace: TreeRootFace | null = selectedRootId == null ? null : findDrawnPerson(drawnRoots, selectedRootId);
  // The chrome renders before the data does, so its controls must read as
  // "not yet" rather than as "unavailable": without this, the mode buttons were
  // clickable but inert (handleModeChange needs a root), Focus View claimed
  // "· n/a", and the search dropdown said "no people found" on a populated tree.
  const chromeReady = treeData !== null;
  const canViewDescendants = currentPersonInfo?.hasDescendants ?? true;
  const canViewAncestors = currentPersonInfo?.hasAncestors ?? true;
  // Focus view needs a connection in EITHER direction, not both. A leaf (no
  // descendants) still renders a valid Stage-D focus view: the centre cluster is
  // rooted at the parent, so the focus person simply appears as a childless node.
  // Requiring both directions used to disable the control for every leaf.
  const canFocus = (currentPersonInfo?.hasAncestors || currentPersonInfo?.hasDescendants) ?? false;
  // One settings bundle for the Display menu and the Display sheet below lg (#936).
  const display: TreeDisplayProps = {
    orientation: orientation,
    onOrientationChange: setOrientation,
    barZoomThreshold,
    onBarZoomThresholdChange: setBarZoomThreshold,
    depth,
    maxDepth,
    onDepthCommit: setDepth,
    showAges: showAgeIndicator,
    onShowAgesChange: setShowAgeIndicator,
    showStatus: showStatusMark,
    onShowStatusChange: setShowStatusMark,
    colorblind: colorblindMode,
    onColorblindChange: setColorblindMode,
    secondNameType,
    onSecondNameTypeChange: setSecondNameType,
    underName,
    onUnderNameChange: setUnderName,
    spacing,
    onSpacingChange: setSpacing,
    arrangement,
    // Compact and Even differ in extent, so re-centre on the root after a switch.
    onArrangementChange: (value) => { setArrangement(value); refit(); },
    showGaps,
    // Empty parent slots are a way to add a parent: viewers get neither them nor the switch.
    onShowGapsChange: canAddParent ? setShowGaps : undefined,
    stepFamilies,
    onStepFamiliesChange: setStepFamilies,
    stepChildren,
    onStepChildrenChange: setStepChildren,
    mutePartners,
    onMutePartnersChange: setMutePartners,
    view: mode,
    chart,
    onChartChange: changeChart,
    fanShape,
    onFanShapeChange: setFanShape,
    fanGenerations,
    onFanGenerationsChange: setFanGenerations,
    fanColour,
    onFanColourChange: setFanColour,
    fanYears,
    onFanYearsChange: setFanYears,
    fanSweep,
    onFanSweepChange: setFanSweep,
    hourglassUp,
    onHourglassUpChange: setHourglassUp,
    hourglassDown,
    onHourglassDownChange: (v) => { setHourglassDown(v); setFanFitVersion((n) => n + 1); },
    pedigreeGenerations,
    pedigreeMaxGenerations: pedigreeLimit,
    onPedigreeGenerationsChange: (v) => { setPedigreeGenerations(v); setFanFitVersion((n) => n + 1); },
    pedigreeBoxes,
    onPedigreeBoxesChange: isMobile ? undefined : (v) => { setPedigreeBoxes(v); setFanFitVersion((n) => n + 1); },
    pedigreeNumbers,
    onPedigreeNumbersChange: setPedigreeNumbers,
  };

  return (
    // On a phone the tree's own header replaces the app bar (#1122), so the page takes the whole height.
    <PageShell variant="workspace" className="flex flex-col overflow-hidden" style={{ height: isMobile ? '100dvh' : 'calc(100dvh - var(--nav-h))' }}>
      <TreeHeader
        mode={mode}
        ready={chromeReady}
        canViewDescendants={canViewDescendants}
        canViewAncestors={canViewAncestors}
        canFocus={canFocus}
        onModeChange={handleModeChange}
        currentPersonInfo={currentPersonInfo}
        rootFace={rootFace}
        onBringIntoView={bringIntoView}
        canExport={activePermission !== 'view'}
        onExport={exportCurrent}
        onPrint={() => setPrintOpen(true)}
        isExporting={isExporting}
        selectedRootId={selectedRootId}
        search={search}
        display={display}
      />

      {/* Tree container: canvas + person panel (no left rail since #71). */}
      <div className="flex-1 flex overflow-hidden relative">

        {/* Canvas wrapper. The control bar above renders immediately —
            only this interior waits on the fetch. */}
        <div ref={containerRef} className="flex-1 relative">
          {selectedPersonId !== null && treeData && (
            <PersonSidebar
              personId={selectedPersonId}
              onClose={() => setSelectedPersonId(null)}
              onFocusPerson={centred ? fanRecentre : guardedPersonSelect}
              focusLabel={centred ? centreLabel : undefined}
              onDataChanged={onTreeEdited}
              onRelate={centred ? undefined : relating.startPicking}
              focusNameKey={focusNameKey}
              note={fan ? <FanPanelNote personId={selectedPersonId} colour={fanColour} facts={fanFacts.facts} checks={fanFacts.checks} /> : undefined}
            />
          )}

          {error && !treeData ? (
            <div className="h-full flex items-center justify-center p-4">
              <div className="w-full max-w-[520px] space-y-3">
                <InlineDataError
                  message={error}
                  retryLabel={tCommon('retry')}
                  onRetry={retry}
                />
                <div className="text-center">
                  <Link href="/" className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-link hover:bg-hover-surface rounded-lg transition-colors">{tCommon('back_home')}</Link>
                </div>
              </div>
            </div>
          ) : phase === 'ready' && !treeData ? (
            <div className="h-full flex items-center justify-center p-4">
              <Card pad={false} className="p-8 text-center max-w-[360px]" style={{ width: '100%' }}>
                <h2 className="text-md font-bold mb-2" style={{ color: 'var(--text)' }}>{t('no_tree')}</h2>
                <p className="muted text-sm mb-4">{t('no_tree_desc')}</p>
                <Button variant="primary" size="md" icon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => openQuickAdd('person')}>{t('add_first')}</Button>
              </Card>
            </div>
          ) : !treeData ? (
            // Canvas-only loading state — same skeleton the dynamic import falls back
            // to, so the chrome stays put and only this region swaps. A quick load
            // (Focus here, a re-root) stays blank: the full-canvas slab only appears
            // once the load outlasts useLoadPhase's delay, so it can't flash.
            <div className="h-full p-2" role="status" aria-busy="true" aria-label={t('loading')}>
              {phase === 'loading' && <div className="skeleton tree-canvas-skeleton w-full h-full rounded-lg" aria-hidden="true" />}
            </div>
          ) : (
          <>
            {error && (
              <InlineDataError
                className="absolute left-3 right-3 top-3 z-10"
                message={error}
                retryLabel={tCommon('retry')}
                onRetry={retry}
              />
            )}
            {pedigree ? (
              mode === 'ancestors' ? (
                <PedigreeChart
                  ref={pedigreeRef}
                  tree={treeData.tree}
                  generations={pedigreeGenerations}
                  boxes={pedigreeBoxes}
                  numbers={pedigreeNumbers}
                  gaps={canAddParent && showGaps}
                  facts={pedigreeFacts}
                  selectedId={selectedPersonId}
                  onSelect={guardedSidebarSelect}
                  onRecentre={fanRecentre}
                  onPersonMenu={setMenu}
                  onAddParent={canAddParent ? onAddParent : undefined}
                  onBackgroundClick={() => { setShowDropdown(false); if (relating.relate) relating.clear(); }}
                  fitVersion={fanFitVersion}
                />
              ) : <div className="h-full p-2" role="status" aria-busy="true" aria-label={t('loading')} />
            ) : fan ? (
              mode === 'ancestors' ? (
                <FanChart
                  ref={fanRef}
                  tree={treeData.tree}
                  shape={hourglass ? 'half' : fanShape}
                  generations={hourglass ? hourglassUp : fanGenerations}
                  colour={fanColour}
                  showYears={fanYears}
                  halfSweep={hourglass ? FAN_HALF_SWEEP : fanSweep}
                  below={hourglassBelow}
                  gaps={canAddParent && showGaps}
                  selectedId={selectedPersonId}
                  onSelect={guardedSidebarSelect}
                  onRecentre={fanRecentre}
                  onPersonMenu={setMenu}
                  onAddParent={canAddParent ? onAddParent : undefined}
                  onBackgroundClick={() => { setShowDropdown(false); if (relating.relate) relating.clear(); }}
                  fitVersion={fanFitVersion}
                  treeId={activeTreeId}
                  facts={fanFacts.facts}
                  checks={fanColour === 'research' ? fanFacts.checks : null}
                  colorblind={colorblindMode}
                />
              ) : <div className="h-full p-2" role="status" aria-busy="true" aria-label={t('loading')} />
            ) : (
            <TreeVisualization
              treeData={displayTree ?? treeData.tree}
              mode={mode}
              orientation={orientation}
              focusTrees={displayFocusTrees}
              onReady={onFlowReady}
              onPersonClick={guardedSidebarSelect}
              onPersonDoubleClick={guardedPersonDoubleClick}
              chartEdge={chartEdge}
              onPersonMenu={setMenu}
              onAddParent={canAddParent ? onAddParent : undefined}
              onPaneClick={() => { setShowDropdown(false); if (relating.relate) relating.clear(); }}
              sidebarSelectedId={selectedPersonId}
              colorblindMode={colorblindMode}
              showAgeIndicator={showAgeIndicator}
              showStatusMark={showStatusMark}
              secondNameType={secondNameType}
              cardNames={treeData.cardNames}
              underName={underName}
              spacing={spacing}
              arrangement={arrangement}
              showGaps={canAddParent && showGaps}
              stepFamilies={stepFamilies}
              stepChildren={stepChildren}
              mutePartners={mutePartners}
              relate={isMobile ? undefined : relating.relate}
              cardFacts={treeData.cardFacts}
              barZoomThreshold={barZoomThreshold}
              fitViewVersion={fitViewVersion}
              isExporting={isExporting}
            />
            )}
            {menu && menuPerson && (
              <TreePersonMenu
                key={`${menu.personId}-${menu.x}-${menu.y}`}
                request={menu}
                name={menuPerson.name}
                lifespan={menuPerson.lifespan}
                actions={menuActions(menu.personId)}
                focusLabel={centred ? centreLabel : undefined}
                onClose={() => setMenu(null)}
                onReopen={setMenu}
              />
            )}
            {gapPick && (
              <GapParentFinder
                key={`${gapPick.gap.childId}-${gapPick.gap.slot}`}
                pick={gapPick}
                treeId={activeTreeId}
                canUndo={activePermission === 'owner' || activePermission === 'edit'}
                onChanged={onTreeEdited}
                onClose={() => setGapPick(null)}
              />
            )}
            {relativePick && (
              <RelativeFinder
                key={`${relativePick.personId}-${relativePick.role}`}
                pick={relativePick}
                treeId={activeTreeId}
                canUndo={activePermission === 'owner' || activePermission === 'edit'}
                onChanged={onTreeEdited}
                onClose={closeRelative}
              />
            )}
            {!isMobile && (
              <>
                <TreeRelateHint
                  picking={relating.picking != null}
                  shiftHeld={relating.shiftHeld && relating.picking == null && relating.pair.second == null}
                  firstName={relating.picking != null ? nameOf(relating.picking) : null}
                  onCancel={relating.clear}
                />
                <TreeRelateCard pair={relating.pair} result={relating.result} drawn={drawn} nameOf={nameOf} treeId={activeTreeId} onClear={relating.clear} onShowWhole={(id) => navigateTree(id, 'descendants')} />
              </>
            )}
          </>
          )}
        </div>
      </div>

      {printOpen && printRoot && (
        <TreePrintDialog
          open
          onClose={() => setPrintOpen(false)}
          root={printRoot}
          treeName={treeName}
          treeId={activeTreeId}
          view={printView}
        />
      )}
      <TreeOverlays isSavingTree={isSavingTree} isExporting={isExporting} />
    </PageShell>
  );
}

function TreeSuspenseFallback() {
  const t = useTranslations('treeView');
  return (
    <div style={{ minHeight: 'calc(100dvh - var(--nav-h))', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span className="muted text-base">{t('loading')}</span>
    </div>
  );
}

export default function TreePage() {
  return (
    <Suspense fallback={<TreeSuspenseFallback />}>
      <TreePageContent />
    </Suspense>
  );
}
