'use client';

import React, { useCallback } from 'react';
import { usePersonMenuGestures, type PersonMenuRequest } from './usePersonMenuGestures';
import {
  ReactFlow,
  Background,
  MiniMap,
  Panel,
  useNodesState,
  useEdgesState,
  useStore,
  useReactFlow,
  ReactFlowProvider,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Search } from '@/lib/icons';

import PersonNode from './PersonNode';
import PedigreeGapNode, { ParentStubNode } from './PedigreeGapNode';
import { ChartEdgeStubNode, EDGE_STUB_HORIZONTAL, EDGE_STUB_VERTICAL } from './ChartEdgeStubNode';
import MarriageJoinNode from './MarriageJoinNode';
import PersonBarNode from './PersonBarNode';
import PersonCompactNode from './PersonCompactNode';
import { relateRoles, type RelatePair } from '@/lib/tree/relate';
import BranchEdge from './BranchEdge';
import SpouseEdge from './SpouseEdge';
import { useTreeLayoutMode } from './useTreeLayoutMode';
import type { TreeSpacing, TreeArrangement, TreeOrientation } from '@/lib/tree/geometry';
import { TreeNode, FocusTrees, TreeCardNames, TreeSecondNameType, type TreeUnderName, type TreeCardFacts, type GapTarget, type FlowNode, type FlowEdge, type TreeFlowInstance, type ChartEdgeParentFamily, type ChartEdgeChild } from './types';
import { BAR_CARD_WIDTH, BAR_CARD_HEIGHT, cardSize } from '@/lib/tree/geometry';
import { naturalFitZoom, READABLE_ZOOM } from '@/lib/tree/fitView';
import DebugOverlay from './DebugOverlay';
import { ZoomButtons } from '@/app/components/ZoomButtons';
import { useTranslations } from 'next-intl';
import { quietReactFlowStrictModeWarning } from './quietReactFlowStrictModeWarning';

/**
 * Zoom in, out and fit: the same buttons as the fan, hourglass and pedigree, bottom
 * left, clear of the minimap, the credit line and the person panel on the right.
 */
function TreeZoomControls() {
  const t = useTranslations('treeView');
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <Panel position="bottom-left" className="!m-3">
      <ZoomButtons
        className="hidden md:flex"
        labels={{ in: t('zoom_in'), out: t('zoom_out'), fit: t('zoom_fit') }}
        onZoomIn={() => { void zoomIn({ duration: 200 }); }}
        onZoomOut={() => { void zoomOut({ duration: 200 }); }}
        onFit={() => { void fitView({ duration: 300 }); }}
      />
    </Panel>
  );
}

/**
 * Live zoom-level badge rendered inside the React Flow canvas.
 * Reads the transform directly from the React Flow store so it updates
 * on every pan/zoom without any extra state management.
 */
function ZoomIndicator() {
  const zoom = useStore((s) => s.transform[2]);
  const pct  = Math.round(zoom * 100);

  return (
    <Panel position="top-right" className="!m-2.5">
      <div
        className="gap-[5px] py-1 pr-[9px] pl-[7px] rounded-[7px] backdrop-blur-[6px]"
        style={{
          display: 'flex',
          alignItems: 'center',
          background: 'color-mix(in srgb, var(--color-card) 88%, transparent)',
          border: '1px solid var(--color-border)',
          boxShadow: '0 1px 3px color-mix(in srgb, var(--color-border) 60%, transparent)',
          userSelect: 'none',
          pointerEvents: 'none',
        }}
      >
        {/* Magnifying-glass icon in muted colour */}
        <Search
          width={11}
          height={11}
          stroke="var(--color-text-muted)"
          strokeWidth={2.2}
          style={{ flexShrink: 0 }}
          aria-hidden="true"
        />

        {/* Percentage — re-keyed on each change to replay the tick animation */}
        <span
          key={pct}
          className="text-xs font-medium"
          style={{
            fontVariantNumeric: 'tabular-nums',
            color: 'var(--color-text-muted)',
            minWidth: '3ch',
            textAlign: 'right',
            lineHeight: 1,
            animation: 'zoom-tick 0.18s ease-out both',
          }}
        >
          {pct}%
        </span>
      </div>
    </Panel>
  );
}

// Above this node count the minimap stops being useful AND becomes harmful (#193 #3):
// on a large, zoomed-out tree its per-node rects shrink to sub-pixel and — because
// `onlyRenderVisibleElements` leaves off-screen nodes unmounted/unmeasured — it renders
// effectively blank, while a fixed bottom-right overlay still covers 1–2 real cards.
// Hiding it past the threshold turns a blank, obstructing panel into simply absent. The
// deeper React Flow fix (give minimap nodes measured dimensions so they draw when culled)
// is a separate investigation tracked in #193.
const MINIMAP_MAX_NODES = 300;

/**
 * The second-line fields a card gets for the Display menu's "Second name". With
 * Nickname chosen the main line drops the merged nickname for the original name,
 * since the nickname now has a line of its own.
 */
function secondNameData(
  personId: number,
  type: TreeSecondNameType | null,
  cardNames: Record<number, TreeCardNames> | undefined,
): { secondNameOn: boolean; secondName: string | null; mainName?: string } {
  if (!type) return { secondNameOn: false, secondName: null };
  const names = cardNames?.[personId];
  const secondName = names?.byType[type] ?? null;
  const mainName = type === 'Nickname' && names?.original ? names.original : undefined;
  return { secondNameOn: true, secondName, ...(mainName ? { mainName } : {}) };
}

/** The line under the name (#12): nothing for dates (the card draws its lifespan),
 *  else the chosen fact, or null for a blank line. */
function underNameData(
  personId: number,
  underName: TreeUnderName,
  cardFacts: Record<number, TreeCardFacts> | undefined,
): { underName?: Exclude<TreeUnderName, 'dates'>; underText?: string | null } {
  if (underName === 'dates') return {};
  return { underName, underText: cardFacts?.[personId]?.[underName] ?? null };
}

/**
 * The chart-edge stub node (#367): above the Descendants start card when they
 * have parents, below the Ancestors start card when they have children (to its
 * left in horizontal Descendants, its right in horizontal Ancestors). It sits in the empty gap past the chart's edge,
 * so it takes no layout room. Null in Focus, or with nothing past the edge.
 */
function chartEdgeStubNode(
  nodes: FlowNode[],
  layoutModeId: string,
  orientation: TreeOrientation,
  secondName: boolean,
  edge: TreeVisualizationProps['chartEdge'],
  onGo: (personId: number) => void,
): FlowNode | null {
  if (!edge || (layoutModeId !== 'descendants' && layoutModeId !== 'ancestors')) return null;
  const direction = layoutModeId === 'descendants' ? 'up' : 'down';
  if (direction === 'up' ? edge.parentFamilies.length === 0 : edge.children.length === 0) return null;
  const root = nodes.find((n) => (n.type === 'person' || n.type === 'personBar' || n.type === 'personCompact') && n.data.person.id === edge.rootId && !n.data.isSpouse && !n.data.repeatOf);
  if (!root) return null;
  const horizontal = orientation === 'horizontal';
  let position: { x: number; y: number };
  if (horizontal) {
    const x = direction === 'up' ? root.position.x - EDGE_STUB_HORIZONTAL.width : root.position.x + BAR_CARD_WIDTH;
    position = { x, y: root.position.y + (BAR_CARD_HEIGHT - EDGE_STUB_HORIZONTAL.height) / 2 };
  } else {
    const card = cardSize(orientation, secondName);
    const x = root.position.x + card.width / 2 - EDGE_STUB_VERTICAL.width / 2;
    position = { x, y: direction === 'up' ? root.position.y - EDGE_STUB_VERTICAL.height : root.position.y + card.height };
  }
  return {
    id: 'chart-edge-stub',
    type: 'chartEdgeStub',
    position,
    draggable: false,
    selectable: false,
    focusable: false,
    zIndex: 5,
    data: {
      person: root.data.person,
      edgeStub: { direction, horizontal, rootName: edge.rootName, parentFamilies: edge.parentFamilies, children: edge.children, onGo },
    },
  };
}

// Module constants, so React Flow's "new nodeTypes object" warning is a Strict Mode false positive.
quietReactFlowStrictModeWarning();

/**
 * Register custom node types
 */
const nodeTypes = {
  person: PersonNode,
  personBar: PersonBarNode,
  personCompact: PersonCompactNode,
  pedigreeGap: PedigreeGapNode,
  pedigreeGapBar: PedigreeGapNode,
  pedigreeGapCompact: PedigreeGapNode,
  marriageJoin: MarriageJoinNode,
  parentStub: ParentStubNode,
  parentStubBar: ParentStubNode,
  chartEdgeStub: ChartEdgeStubNode,
};

/**
 * Register custom edge types
 */
const edgeTypes = {
  branch: BranchEdge,
  // The built-in smoothstep path, plus the near-child drop snap (#15).
  smoothstep: BranchEdge,
  spouse: SpouseEdge,
};

interface TreeVisualizationProps {
  treeData: TreeNode;
  mode?: 'descendants' | 'ancestors' | 'focus';
  /** The Display menu's Layout, focus view included (#337): Vertical picture,
   *  Vertical compact (#379) or Horizontal. */
  orientation?: TreeOrientation;
  focusTrees?: FocusTrees;
  onReady?: (instance: TreeFlowInstance) => void;
  onPersonClick?: (id: number, opts?: { shift?: boolean }) => void;
  onPersonDoubleClick?: (id: number) => void;
  /** A person card's menu (#257): right-click, the context-menu key, or a long press. */
  onPersonMenu?: (req: PersonMenuRequest) => void;
  /** Editors only: an empty pedigree slot was clicked, so add that parent (#305). */
  onAddParent?: (gap: GapTarget, anchor: HTMLElement) => void;
  onPaneClick?: () => void;
  sidebarSelectedId?: number | null;
  colorblindMode?: boolean;
  showAgeIndicator?: boolean;
  /** The living-status mark on the cards (#68). */
  showStatusMark?: boolean;
  /** The Display menu's "Second name" type, or null for none. Vertical cards only. */
  secondNameType?: TreeSecondNameType | null;
  /** Each person's names for the second line (from the tree payload). */
  cardNames?: Record<number, TreeCardNames>;
  /** The Display menu's Spacing (#249), a layout input; Normal is today's gaps. */
  spacing?: TreeSpacing;
  /** The Display menu's Arrangement (#250), a layout input; Compact is today's. */
  arrangement?: TreeArrangement;
  /** Display › Empty parent slots: the Even ancestors chart's dashed slots for
   *  unknown parents. Decoration only; the slots keep their space when hidden. */
  showGaps?: boolean;
  /** Display › Partners' other marriages (#350): draw them faded. A layout input. */
  stepFamilies?: boolean;
  /** Display › Show step-children: the person's own stepchildren. */
  stepChildren?: boolean;
  /** Display › Fade partners: partner cards fade so the bloodline reads on its
   *  own. Descendants only; decoration, never a layout input. */
  mutePartners?: boolean;
  /** "How are they related?" (#256): the two people and the path between them
   *  (empty until it is known). Decoration only; never a layout input. */
  relate?: { pair: RelatePair; path: number[] };
  /** The Display menu's "Under the name" (#12) and the facts it reads. */
  underName?: TreeUnderName;
  cardFacts?: Record<number, TreeCardFacts>;
  /** DEBUG (bar review): zoom threshold for the bar's name-only mode. */
  barZoomThreshold?: number;
  /** Increment this to trigger a fitView; silent reloads should NOT increment it. */
  fitViewVersion?: number;
  /** True while a JPEG export is in progress — disables viewport virtualization
   *  so the off-screen nodes are mounted for the full-tree capture. */
  isExporting?: boolean;
  /** The start person and what lies past their edge of the chart (#367): their
   *  parent families (Descendants) and children (Ancestors). */
  chartEdge?: { rootId: number; rootName: string; parentFamilies: ChartEdgeParentFamily[]; children: ChartEdgeChild[] };
}

/**
 * TreeVisualization Component
 *
 * Main React Flow container that displays the family tree.
 * Uses custom PersonNode components and d3-hierarchy layout.
 *
 * Features:
 * - Zoom/pan interactions
 * - Custom person card nodes
 * - Smooth edge connections
 * - Minimap and controls
 */
function TreeVisualizationInner({ treeData, mode = 'descendants', orientation = 'vertical', focusTrees, onReady, onPersonClick, onPersonDoubleClick, onPersonMenu, onAddParent, onPaneClick, sidebarSelectedId, colorblindMode = false, showAgeIndicator = false, showStatusMark = true, secondNameType = null, cardNames, underName = 'dates', cardFacts, spacing = 'normal', arrangement = 'compact', showGaps = true, stepFamilies = false, stepChildren = false, mutePartners = false, relate, barZoomThreshold = 0.6, fitViewVersion = 0, isExporting = false, chartEdge }: TreeVisualizationProps) {
  const [debugMode, setDebugMode] = React.useState(false);

  React.useEffect(() => {
    if (process.env.NODE_ENV !== 'development' && !process.env.NEXT_PUBLIC_DEBUG_OVERLAY) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'd' && e.key !== 'D') return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      setDebugMode((prev) => !prev);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // One dispatch through the layout-mode registry — no per-mode branching
  // here. Focus data wins when present; 'focus' without focusTrees degrades
  // to a descendants layout (matching the registry's own fallback).
  // Note: sidebar selection is NOT a layout input — it is decorated onto the
  // nodes in the effect below, so opening the sidebar never re-runs d3.
  const layoutModeId = focusTrees ? 'focus' : (mode === 'focus' ? 'descendants' : mode);
  // The second name line is on the vertical cards only: bars keep today's look.
  const secondName = secondNameType != null && orientation !== 'horizontal';
  const { nodes: layoutNodes, edges: layoutEdges, bounds, anchor } = useTreeLayoutMode(
    layoutModeId,
    { tree: focusTrees ? null : treeData, focusTrees, orientation, secondName, spacing, arrangement, stepFamilies, stepChildren },
  );

  // React Flow state management
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(layoutNodes);
  // The couple whose numbered partner card is hovered (#368).
  const [hoverCouple, setHoverCouple] = React.useState<[number, number] | null>(null);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(layoutEdges);
  // The cards' zoom breakpoint (names grow below it); the marriage marks grow too.
  const zoomedOut = useStore((s) => s.transform[2] < 0.6);

  // Theme-aware colors for React Flow components
  const [bgColor, setBgColor] = React.useState('#ddd');
  const [nodeColor, setNodeColor] = React.useState('#3b82f6');

  // Store React Flow instance for fitView
  const reactFlowInstanceRef = React.useRef<TreeFlowInstance | null>(null);

  // Track fitViewVersion to only fitView when explicitly requested by the parent
  const prevFitViewVersionRef = React.useRef<number>(-1);

  // Ref to the container div — dimensions read inside fitViewWithAnchor at call
  // time to avoid stale-closure races with the React Flow store width/height.
  const containerDivRef = React.useRef<HTMLDivElement | null>(null);

  // Hidden until the viewport has been positioned — prevents the tree from
  // flashing in at the wrong location before the anchor-based fit runs.
  const [isPositioned, setIsPositioned] = React.useState(false);

  /**
   * Smart fit-view that horizontally centers on the layout's declared anchor
   * node (root, leaf, or focus person) and pins it vertically per the anchor's
   * placement, at READABLE_ZOOM. This only applies when the whole tree would fit
   * only below that zoom, where card names turn unreadable (FL-1). Trees that fit
   * at a readable zoom keep the default fitView centering.
   *
   * `bounds` and `anchor` come from the layout output — the renderer does not
   * recompute bounding boxes or re-derive per-mode anchor policy.
   */
  const fitViewWithAnchor = useCallback((instance: TreeFlowInstance, animated = true) => {
    if (!bounds || !anchor) {
      instance.fitView({ padding: 0.2, duration: animated ? 200 : 0, minZoom: READABLE_ZOOM });
      return;
    }

    const { width: CARD_W, height: CARD_H } = cardSize(orientation, secondName);
    const FIT_PADDING   = 0.2;

    // Read from the DOM ref at call time — avoids stale closure if the React
    // Flow store hasn't measured the container yet when the callback was created.
    const w = containerDivRef.current?.clientWidth  || window.innerWidth;
    const h = containerDivRef.current?.clientHeight || window.innerHeight;

    // Zoom that would let the whole tree fill the viewport with padding (capped at 2x).
    const naturalZoom = naturalFitZoom(bounds, w, h, FIT_PADDING, 2);

    // If the whole tree fits at a readable zoom, center it on the full bounding box
    // rather than anchoring. READABLE_ZOOM is a single viewport-independent value
    // (naturalZoom already accounts for canvas size) — see lib/tree/fitView.ts.
    if (naturalZoom >= READABLE_ZOOM) {
      instance.fitView({ padding: FIT_PADDING, duration: animated ? 200 : 0, minZoom: READABLE_ZOOM, maxZoom: 2 });
      return;
    }

    // Tree only fits whole below a readable zoom — open on the anchor instead.
    const allNodes = instance.getNodes();
    const anchorNode =
      allNodes.find(n => n.id === anchor.nodeId) ??
      // Fallback (anchor id missing from the rendered set): use the vertical
      // extreme that matches the placement.
      (allNodes.length
        ? allNodes.reduce((a, b) => {
            if (anchor.placement === 'left') return a.position.x <= b.position.x ? a : b;
            if (anchor.placement === 'right') return a.position.x >= b.position.x ? a : b;
            return (anchor.placement === 'bottom' ? a.position.y >= b.position.y : a.position.y <= b.position.y) ? a : b;
          })
        : null);
    if (!anchorNode) {
      instance.fitView({ padding: FIT_PADDING, duration: animated ? 200 : 0, minZoom: READABLE_ZOOM });
      return;
    }

    const zoom = READABLE_ZOOM;
    const VERT_PAD = 60;
    const HORIZ_PAD = 60;

    // Horizontal placement: 'left' / 'right' pin the anchor to that viewport edge
    // (wide horizontal trees read from the root); everything else centers the
    // anchor horizontally.
    const targetX =
      anchor.placement === 'left'
        ? HORIZ_PAD - anchorNode.position.x * zoom
        : anchor.placement === 'right'
          ? w - HORIZ_PAD - (anchorNode.position.x + CARD_W) * zoom
          : w / 2 - (anchorNode.position.x + CARD_W / 2) * zoom;

    // Position the anchor vertically per the layout-declared placement
    // ('left', 'right' and 'center' all center vertically).
    const targetY =
      anchor.placement === 'top'
        ? VERT_PAD - anchorNode.position.y * zoom
        : anchor.placement === 'bottom'
          ? h - VERT_PAD - CARD_H * zoom - anchorNode.position.y * zoom
          : h / 2 - (anchorNode.position.y + CARD_H / 2) * zoom; // center / left / right

    instance.setViewport({ x: targetX, y: targetY, zoom }, { duration: animated ? 200 : 0 });
  }, [bounds, anchor, orientation, secondName]);

  // Latest sidebar selection kept in a ref so the full-rebuild effect below can
  // stamp the initial isSidebarSelected without depending on sidebarSelectedId —
  // selection changes are applied surgically by a separate effect, so opening
  // the sidebar never rebuilds every node's data object. Synced in an effect
  // (not during render) and declared before the rebuild effect, so on any commit
  // that changes both selection and layout the ref is current before the rebuild
  // reads it; on a layout-only rebuild (e.g. a silent reload after a sidebar
  // edit) the ref retains the still-open selection so its highlight is preserved.
  const sidebarSelectedIdRef = React.useRef(sidebarSelectedId);
  React.useEffect(() => {
    sidebarSelectedIdRef.current = sidebarSelectedId;
  }, [sidebarSelectedId]);

  // Full (re)decoration of the pure layout output with interaction state
  // (callbacks, display prefs). Runs only when the layout, callbacks, display
  // prefs, or an explicit fit-view request change — NOT on sidebar selection —
  // because it rebuilds every node's data (new identity), re-rendering all
  // cards. Decoration is post-layout, so none of it is a layout input: it never
  // re-runs d3.
  React.useEffect(() => {
    const selectedId = sidebarSelectedIdRef.current;
    // Display › Empty parent slots: off drops the dashed slots and their dotted lines.
    const shownNodes = showGaps ? layoutNodes : layoutNodes.filter((n) => !n.data.placeholder);
    const shownEdges = showGaps ? layoutEdges : layoutEdges.filter((e) => !(e.data as { missing?: boolean } | undefined)?.missing);
    const muted = mutePartners && layoutModeId === 'descendants';
    const nodesWithCallback = shownNodes.map((node) => ({
      ...node,
      ...(muted && node.data.isSpouse ? { className: 'tree-node--muted' } : {}),
      data: {
        ...node.data,
        ...(node.data.marriageBadge ? { onCoupleHover: setHoverCouple } : {}),
        // The compact card's ring takes a line style per sex in colourblind mode (#379).
        ...(node.data.marriageBadge || node.data.marriageRings || node.type === 'personCompact' ? { colorblindMode } : {}),
        ...(muted && node.data.marriageRings ? { mutePartners: true } : {}),
        isSidebarSelected: selectedId != null && node.data.person.id === selectedId,
        onPersonClick,
        onPersonDoubleClick,
        ...(node.data.placeholder && onAddParent ? { onAddParent } : {}),
        showAgeIndicator,
        showStatusMark,
        barZoomThreshold,
        ...secondNameData(node.data.person.id, secondName ? secondNameType : null, cardNames),
        ...underNameData(node.data.person.id, underName, cardFacts),
      },
    }));
    // The comparison (#256): roles on the cards, the path's lines in copper.
    const roles = relate ? relateRoles(nodesWithCallback, shownEdges, relate.pair, relate.path) : null;
    const decorated = roles ? nodesWithCallback.map((node) => {
      const r = roles.node.get(node.id);
      return r ? { ...node, data: { ...node.data, relate: r } } : node;
    }) : nodesWithCallback;
    const stub = isExporting || !onPersonDoubleClick ? null : chartEdgeStubNode(decorated, layoutModeId, orientation, secondName, chartEdge, onPersonDoubleClick);
    setNodes(stub ? [...decorated, stub] : decorated);

    // Inject colorblindMode into branch edges so the custom edge renderer can show/hide shapes
    const edgesWithMode = shownEdges.map((edge) => {
      const withMode = edge.type === 'branch' ? { ...edge, data: { ...edge.data, colorblindMode } } : edge;
      const r = roles?.edge.get(edge.id);
      if (r === 'on') return { ...withMode, zIndex: 1, style: { ...withMode.style, stroke: 'var(--color-primary)', strokeWidth: 3, strokeDasharray: undefined } };
      if (r === 'dim') return { ...withMode, className: 'tree-edge--dim' };
      // Fade partners: a childless marriage's line fades with the partner card.
      if (muted && edge.type === 'spouse' && (edge.data as { childless?: boolean } | undefined)?.childless) return { ...withMode, className: 'tree-edge--muted' };
      return withMode;
    });
    setEdges(edgesWithMode);

    // Only fitView when the parent explicitly requests it (non-silent reloads)
    if (fitViewVersion !== prevFitViewVersionRef.current) {
      prevFitViewVersionRef.current = fitViewVersion;
      setIsPositioned(false); // hide while the new layout settles
      setTimeout(() => {
        const inst = reactFlowInstanceRef.current;
        if (inst) fitViewWithAnchor(inst, false); // no animation — tree is hidden
        requestAnimationFrame(() => setIsPositioned(true));
      }, 50);
    }
  }, [layoutNodes, layoutEdges, setNodes, setEdges, onPersonClick, onPersonDoubleClick, onAddParent, colorblindMode, showAgeIndicator, showStatusMark, secondName, secondNameType, cardNames, underName, cardFacts, relate, showGaps, barZoomThreshold, fitViewVersion, fitViewWithAnchor, isExporting, layoutModeId, orientation, chartEdge, mutePartners]);

  // Who married whom (#368): hovering a numbered partner card, or opening one in
  // the panel, thickens that couple's line and fades the person's other
  // marriages. Decoration only, on the edges as rendered; never a layout input.
  const selectedCouple = React.useMemo((): [number, number] | null => {
    if (sidebarSelectedId == null) return null;
    const card = nodes.find((n) => n.data.marriageBadge && n.data.person.id === sidebarSelectedId);
    return card?.data.parentPersonId != null ? [card.data.parentPersonId, sidebarSelectedId] : null;
  }, [nodes, sidebarSelectedId]);
  const couple = isExporting || relate ? null : hoverCouple ?? selectedCouple;
  // The line is raised over the person's other partner cards, which fade, so it
  // reads at full strength across the ones it runs behind; the couple's own two
  // cards are raised above the line, so it still runs under their numbers.
  const shownEdges = React.useMemo(() => {
    if (!couple) return edges;
    const [a, b] = couple;
    return edges.map((e) => {
      const c = (e.data as { couple?: [number, number] } | undefined)?.couple;
      if (!c || c[0] !== a) return e;
      // The hovered couple's line shows at full strength, even a faded partner's (Fade partners).
      if (c[1] === b) return { ...e, className: undefined, zIndex: 1, style: { ...e.style, strokeWidth: 3.5 } };
      return { ...e, className: 'tree-edge--dim' };
    });
  }, [edges, couple]);
  const shownNodes = React.useMemo(() => {
    if (!couple) return nodes;
    const [a, b] = couple;
    const active = nodes.find((n) => n.data.marriageBadge && n.data.parentPersonId === a && n.data.person.id === b)?.data.marriageBadge?.n;
    return nodes.map((n) => {
      if (n.data.marriageBadge && n.data.parentPersonId === a) {
        return n.data.person.id === b ? { ...n, zIndex: 2 } : { ...n, className: `${n.className ?? ''} tree-node--under`.trim() };
      }
      // The person's card: raised, with the other marriages' rings dimmed.
      return n.data.marriageRings && !n.data.isSpouse && n.data.person.id === a
        ? { ...n, zIndex: 2, data: { ...n.data, activeMark: active } }
        : n;
    });
  }, [nodes, couple]);

  // Surgical selection update: flip isSidebarSelected only on the nodes whose
  // selection state actually changed (previously- and newly-selected), leaving
  // every other node's object identity intact so memoized PersonNodes skip the
  // re-render. Opening/closing the sidebar now touches at most two cards.
  React.useEffect(() => {
    setNodes((nds) =>
      nds.map((node) => {
        const selected = sidebarSelectedId != null && node.data.person.id === sidebarSelectedId;
        if (!!node.data.isSidebarSelected === selected) return node;
        return { ...node, data: { ...node.data, isSidebarSelected: selected } };
      }),
    );
  }, [sidebarSelectedId, setNodes]);

  // Read CSS variables and update on theme change
  React.useEffect(() => {
    const updateColors = () => {
      const root = getComputedStyle(document.documentElement);
      setBgColor(root.getPropertyValue('--color-border-light').trim() || '#ddd');
      setNodeColor(root.getPropertyValue('--color-primary').trim() || '#3b82f6');
    };

    updateColors();

    // Listen for theme changes
    const observer = new MutationObserver(updateColors);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class']
    });

    return () => observer.disconnect();
  }, []);

  // Handle React Flow initialization
  const onInit = useCallback(
    (instance: TreeFlowInstance) => {
      reactFlowInstanceRef.current = instance;
      if (onReady) {
        onReady(instance);
      }
      fitViewWithAnchor(instance, false); // no animation — tree is still hidden
      requestAnimationFrame(() => setIsPositioned(true));
    },
    [onReady, fitViewWithAnchor]
  );

  // Stable identity so the MiniMap (which redraws a rect per node on pan/zoom)
  // isn't handed a new nodeColor function every render.
  // A marriage join (#304) or a missing-parent stub (#307) is not a card: leave it off the map.
  const miniMapNodeColor = useCallback((n: FlowNode) => (n.data?.marriageJoin || n.data?.stub ? 'transparent' : nodeColor), [nodeColor]);

  const menuGestures = usePersonMenuGestures(isExporting ? undefined : onPersonMenu);

  return (
    <div
      ref={containerDivRef}
      {...menuGestures}
      // tree-canvas + --tree-panel-inset: the person sidebar is an overlay on the
      // canvas's right edge, so it covered the minimap and the zoom badge. The
      // right-hand React Flow panels slide clear by the sidebar's own width while
      // it is open (see .tree-canvas in globals.css). Inset only — the canvas is
      // NOT resized, so the tree never re-fits or shifts under the user.
      className="tree-canvas"
      data-panel-open={sidebarSelectedId != null && !isExporting ? '' : undefined}
      data-zoomed-out={zoomedOut ? '' : undefined}
      style={{
        width: '100%',
        height: '100%',
        opacity: isPositioned ? 1 : 0,
        transition: isPositioned ? 'opacity 0.15s ease' : 'none',
        // Export renders off-screen with no sidebar; keep the panels put there.
        ['--tree-panel-inset' as string]:
          sidebarSelectedId != null && !isExporting ? 'var(--tree-sidebar-w)' : '0px',
      }}
    >
      <ReactFlow
        nodes={shownNodes}
        edges={shownEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onInit={onInit}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={0.1}
        maxZoom={2}
        onlyRenderVisibleElements={!isExporting}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={true}
        panOnScroll={true}
        zoomOnScroll={true}
        zoomOnPinch={true}
        zoomOnDoubleClick={false}
      >
        {/* Background pattern */}
        <Background color={bgColor} gap={20} size={1} />

        {/* Zoom scale indicator — top-right corner */}
        <ZoomIndicator />

        {/* Zoom controls */}
        <TreeZoomControls />

        {/* Minimap for navigation — hidden on mobile via Tailwind, and hidden entirely
            on very large trees where it renders blank while still covering cards (#193 #3).
            The border + shadow + radius make it read as a deliberate floating overlay
            rather than clipped canvas content (the other half of #193 #3). */}
        {nodes.length <= MINIMAP_MAX_NODES && (
          <MiniMap
            // overflow-hidden: React Flow renders its own square <svg> inside, which
            // otherwise paints past the radius and shows a bleed at each corner.
            className="hidden md:block rounded-lg overflow-hidden border border-border shadow-lg"
            nodeColor={miniMapNodeColor}
            nodeStrokeWidth={3}
            zoomable
            pannable
          />
        )}

        {/* Dev-only debug overlay — toggle with D key */}
        {(process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_DEBUG_OVERLAY) && debugMode && <DebugOverlay />}
      </ReactFlow>
    </div>
  );
}

/**
 * TreeVisualization with ReactFlowProvider wrapper
 * Required for React Flow hooks to work properly
 */
export default function TreeVisualization(props: TreeVisualizationProps) {
  return (
    <ReactFlowProvider>
      <TreeVisualizationInner {...props} />
    </ReactFlowProvider>
  );
}
