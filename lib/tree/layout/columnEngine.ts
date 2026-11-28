/**
 * The single d3-hierarchy column layout engine behind every tree mode.
 *
 * Both client layout paths (`useTreeLayout` for descendants/ancestors,
 * `useFocusTreeLayout` for the three-tree focus composition) previously carried
 * near-identical private copies of this logic, which had already drifted in
 * subtle ways (and their test/debug-script replicas had drifted further).
 * This module is the one implementation; callers parameterize it instead of
 * forking it.
 *
 * Coordinate conventions (canvas space, px):
 *  - A card's position is its TOP-LEFT corner; cards are
 *    PERSON_CARD_WIDTH × PERSON_CARD_HEIGHT.
 *  - d3 lays out main cards on generation rows VERTICAL_SPACING apart; spouse
 *    cards share their main card's row, extending to the right (to the left in
 *    a pre-mirror frame for mirrored trees — the X-flip puts them back on the
 *    right).
 *  - orientation 'down': root row at y=0, children below. orientation 'up'
 *    (ancestors): Y is inverted so the deepest ancestors sit at y=0 and the
 *    root person lands on the bottom row.
 *  - mirrorX reflects card left-edges through x=0 (used by the focus mode
 *    paternal tree so it fans leftward): mirrored_left_edge = -(rawX + CARD_W).
 *  - An optional `shift` then translates the whole tree so a chosen anchor
 *    person's card lands at (targetX, targetY).
 */
import { hierarchy, tree } from 'd3-hierarchy';
import type { TreeNode, Spouse, FlowNode, FlowEdge, LayoutResult, LayoutBounds } from '@/app/components/tree/types';
import {
  PERSON_CARD_WIDTH,
  PERSON_CARD_HEIGHT,
  BAR_CARD_WIDTH,
  MIN_SIBLING_GAP,
  MIN_BRANCH_GAP,
  BRANCH_COLORS,
  DEFAULT_LAYOUT_GEOMETRY,
  COUPLE_CARD_WIDTH,
  COUPLE_BAR_HEIGHT,
  PARTNER_JOIN_SIZE,
  coupleExtent,
  type LayoutGeometry,
  type TreeArrangement,
  type TreePartners,
} from '@/lib/tree/geometry';
import { placeBands, placePedigree, type PedigreeGap } from './evenArrangement';
import { nodeKeyToId, clusterPrefix, type FocusCluster, type NodeKey } from '@/lib/tree/keys';

/** Layout metadata written onto the input nodes during a pass. */
/** Placeholder id of a parent line until its cards' ids are settled. */
const PARENT_EDGE = '\u0000parent';

interface ExtendedTreeNode extends TreeNode {
  _width?: number;
  /** How far the node's cards reach left of its main card's usual left edge: a
   *  couple card is centred on the node, a partner on the left sits before it. */
  _lead?: number;
  _branchColor?: string;
}

export interface ColumnLayoutOptions {
  /** Focus-mode subtree this column belongs to (prefixes node/edge IDs). */
  cluster?: FocusCluster;
  /**
   * 'down' (default): root on top, children flow downward, child edges leave
   * the bottom handle. 'up' (ancestors): Y inverted, child edges leave the top
   * handle, and the matrilineal edge-source rule is disabled (edges between
   * generations point at ancestors, not children).
   */
  orientation?: 'down' | 'up';
  /** Flip the X axis (focus mode's paternal tree fans leftward). */
  mirrorX?: boolean;
  /** Mark the d3 root card as selected (descendants/ancestors modes). */
  selectRoot?: boolean;
  /**
   * Focus person id (focus mode): every card of this person is marked
   * selected, and it is the fallback for lineage marking and anchor shifting.
   * Also enables the lineage splice pass.
   */
  focusPersonId?: number;
  /**
   * Translate the finished layout so `anchorPersonId`'s main card (fallback:
   * the focus person's) lands at (targetX, targetY). Omit for no shift.
   */
  shift?: { targetX: number; targetY?: number; anchorPersonId?: number };
  /**
   * Where to splice the lineage child (the path toward the anchor person)
   * among its siblings: 'first' = innermost/leftmost in d3 space (side trees),
   * 'last' = rightmost (Stage D center, so siblings sit left of the focus).
   * Only applies when focusPersonId is set.
   */
  lineageOrder?: 'first' | 'last';
  /**
   * Card footprint + spacing to lay out against. Defaults to the portrait
   * constants; horizontal mode passes bar geometry. See lib/tree/geometry.ts.
   */
  geometry?: LayoutGeometry;
  /**
   * Give the start person's partners room (#249): when the root has two or more
   * partners with children, each sits over the middle of their own children and
   * the root just before the first, instead of all stacked tight around the root.
   * Descendants mode only; ignored in mirrored trees.
   */
  rootRoom?: boolean;
  /**
   * The Display menu's Arrangement (#250). 'even' replaces d3's packing: bands in
   * descendants ('down'), fixed pedigree slots in ancestors ('up'). Ignored in
   * focus clusters and mirrored trees. See evenArrangement.ts.
   */
  arrangement?: TreeArrangement;
  /**
   * The Display menu's Partners (#248). 'couple' draws a person with one partner
   * as one couple card (children drop from its middle), and a person with more as
   * their own card between partner 1 (left) and partner 2 (right), each marriage a
   * numbered join its children drop from. Ignored in focus clusters and mirrored trees.
   */
  partners?: TreePartners;
  /** The card's size along the generation axis (its height before a transpose),
   *  to centre the partner joins on the row. */
  cardDepth?: number;
}

/**
 * d3 separation callback shared by all modes. Exported so tests and debug
 * tooling exercise the real production formula instead of a copy.
 *
 * d3-hierarchy uses two different argument orderings:
 *   firstWalk (siblings):  separation(rightSibling, leftSibling)  → a=right, b=left
 *   apportion (cousins):   separation(leftContour,  rightContour) → a=left,  b=right
 * The "encroaching" width is the spouse cards extending into the gap. In d3
 * space (pre-mirror) spouses extend rightward for normal trees and leftward
 * for mirrored trees, so the relevant width flips with mirrorX.
 */
export function columnSeparation(
  aWidth: number,
  bWidth: number,
  isSibling: boolean,
  mirrorX: boolean,
  gaps: { sibling: number; branch: number } = { sibling: MIN_SIBLING_GAP, branch: MIN_BRANCH_GAP },
): number {
  const gap = isSibling ? gaps.sibling : gaps.branch;
  const leftWidth = isSibling ? bWidth : aWidth;
  const rightWidth = isSibling ? aWidth : bWidth;
  return (mirrorX ? rightWidth : leftWidth) + gap;
}

/** X-mirror transform: reflect a card's left edge through x=0. */
export function mirrorLeftEdge(rawX: number): number {
  return -(rawX + PERSON_CARD_WIDTH);
}

/** Bounding box of positioned cards (card extents included); null when empty.
 *  `dims` defaults to the portrait footprint; horizontal mode passes bar dims. */
export function layoutBounds(
  nodes: FlowNode[],
  dims: { width: number; height: number } = { width: PERSON_CARD_WIDTH, height: PERSON_CARD_HEIGHT },
): LayoutBounds | null {
  if (nodes.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    // A couple card (#248) is wider (portrait) or taller (bar) than a card.
    const w = n.type === 'couple' ? COUPLE_CARD_WIDTH : dims.width;
    const h = n.type === 'coupleBar' ? COUPLE_BAR_HEIGHT : dims.height;
    if (n.position.x < minX) minX = n.position.x;
    if (n.position.y < minY) minY = n.position.y;
    if (n.position.x + w > maxX) maxX = n.position.x + w;
    if (n.position.y + h > maxY) maxY = n.position.y + h;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Transpose a vertical column-engine result into a horizontal (left-to-right)
 * bar layout: swap each node's x/y (generation → horizontal, sibling spread →
 * vertical, so spouses stack), retype nodes to `personBar`, and rewrite edge
 * handles (parent→child left↔right, spouse connectors top↔bottom).
 *
 * The engine must have been run with horizontal bar geometry (layoutGeometry) so the pre-swap
 * spread extent already carries the bar height.
 *
 * `mirror` (ancestors): the naive swap lands the root on the right; reflect the
 * generation axis so the root sits on the left and generations flow rightward
 * into the past. Reflection uses BAR_CARD_WIDTH to keep card footprints intact.
 *
 * Branch/parent-child edge handles are chosen from the endpoints' final X
 * positions rather than assumed: for a normal parent→child edge the target is
 * to the +x side, but ancestor-mode SIBLING edges run parent→sibling where the
 * parent (source) sits to the RIGHT of the sibling — so the handle must follow
 * geometry, not a fixed rule.
 */
export function transposeToHorizontal(
  result: LayoutResult,
  opts: { mirror: boolean },
): LayoutResult {
  const barType = (t: string | undefined): string =>
    t === 'pedigreeGap' ? 'pedigreeGapBar' : t === 'couple' ? 'coupleBar' : t === 'partnerJoin' ? 'partnerJoin' : 'personBar';
  const nodes: FlowNode[] = result.nodes.map((n) => {
    // The reflection keeps each node's own footprint along the generation axis.
    const depth = n.type === 'partnerJoin' ? PARTNER_JOIN_SIZE : BAR_CARD_WIDTH;
    return {
      ...n,
      type: barType(n.type),
      position: opts.mirror
        ? { x: -(n.position.y + depth), y: n.position.x }
        : { x: n.position.y, y: n.position.x },
    };
  });

  const xById = new Map(nodes.map((n) => [n.id, n.position.x]));
  const edges: FlowEdge[] = result.edges.map((e) => {
    if (e.type === 'spouse') {
      return {
        ...e,
        sourceHandle: 'bottom',
        targetHandle: 'top-target',
        data: { ...(e.data ?? {}), laneAxis: 'y' as const },
      };
    }
    // Route from whichever side actually faces the other node. Handle ids match
    // PersonBarNode's four-sided set (source: right/left-source, target: left/right-target).
    const srcX = xById.get(e.source) ?? 0;
    const tgtX = xById.get(e.target) ?? 0;
    const targetIsRight = tgtX >= srcX;
    return {
      ...e,
      sourceHandle: targetIsRight ? 'right' : 'left-source',
      targetHandle: targetIsRight ? 'left' : 'right-target',
    };
  });
  return { nodes, edges };
}

/**
 * Lay out one tree column: annotate widths and branch colors, sort children by
 * birth year, optionally splice the lineage child to an edge of its sibling
 * group, run d3-tree, then emit React Flow nodes (person + spouse cards) and
 * edges (spouse connectors + parent-child branches).
 */
export function computeColumnLayout(rootNode: TreeNode, opts: ColumnLayoutOptions = {}): LayoutResult {
  const {
    cluster,
    orientation = 'down',
    mirrorX = false,
    selectRoot = false,
    focusPersonId,
    shift,
    lineageOrder = 'first',
    geometry = DEFAULT_LAYOUT_GEOMETRY,
    rootRoom = false,
    arrangement = 'compact',
    partners = 'own',
    cardDepth = PERSON_CARD_HEIGHT,
  } = opts;
  const prefix = clusterPrefix(cluster);

  // ── Partners (#248) ───────────────────────────────────────────────────────
  // 'couple': a person with one partner is one couple card; with more, partner 1
  // sits left of the person and the others right, with numbered joins.
  const couples = partners === 'couple' && !mirrorX && !cluster;
  const partnerKind = (d: TreeNode): 'own' | 'couple' | 'split' => {
    const n = d.spouses?.length ?? 0;
    if (!couples || n === 0) return 'own';
    return n === 1 ? 'couple' : 'split';
  };
  const ext0 = geometry.spreadExtent;
  const step0 = ext0 + geometry.spouseGap;
  const coupleW = coupleExtent(geometry);

  const root = hierarchy<ExtendedTreeNode>(rootNode as ExtendedTreeNode, (d) => d.children);

  const spousesWithKids = (spouses: Spouse[] | undefined): Spouse[] =>
    spouses?.filter((s) => s.hasChildren) ?? [];

  // ── Sort children by birth year at every level ────────────────────────────
  // In d3, the first child gets the smallest (leftmost / most-negative) X.
  // Ascending keeps siblings oldest-to-youngest left-to-right; mirrored trees
  // reverse the sort so the canvas still reads oldest-on-the-left after the
  // X-flip. Unknown birth years sort to the outer end; the sort is stable so
  // ties preserve DB order.
  root.eachBefore((node) => {
    if (!node.children || node.children.length <= 1) return;
    node.children.sort((a, b) => {
      const aYear = a.data.birthYear ?? Number.POSITIVE_INFINITY;
      const bYear = b.data.birthYear ?? Number.POSITIVE_INFINITY;
      return mirrorX ? bYear - aYear : aYear - bYear;
    });
  });

  // ── Lineage marking + splice (focus mode) ─────────────────────────────────
  // Mark the path from the root to the anchor person, then splice the lineage
  // child to the requested edge of its sibling group so Stage D dedup doesn't
  // leave an empty mid-cluster slot and Pass 3 doesn't over-shift side trees.
  if (focusPersonId !== undefined) {
    const lineageMarkerId = shift?.anchorPersonId ?? focusPersonId;
    const lineageIds = new Set<number>();
    const markLineage = (n: { data: ExtendedTreeNode; children?: typeof root.children }): boolean => {
      if (n.data.id === lineageMarkerId) { lineageIds.add(n.data.id); return true; }
      for (const c of n.children ?? []) {
        if (markLineage(c)) { lineageIds.add(n.data.id); return true; }
      }
      return false;
    };
    markLineage(root);

    root.eachBefore((node) => {
      if (!node.children || node.children.length <= 1) return;
      const idx = node.children.findIndex((c) => lineageIds.has(c.data.id));
      if (idx < 0) return;
      if (lineageOrder === 'first' && idx > 0) {
        const [child] = node.children.splice(idx, 1);
        node.children.unshift(child);
      } else if (lineageOrder === 'last' && idx < node.children.length - 1) {
        const [child] = node.children.splice(idx, 1);
        node.children.push(child);
      }
    });
  }

  // ── Width annotation ──────────────────────────────────────────────────────
  root.each((node) => {
    const count = node.data.spouses?.length || 0;
    const kind = partnerKind(node.data);
    node.data._width = kind === 'couple' ? coupleW : geometry.spreadExtent + count * (geometry.spreadExtent + geometry.spouseGap);
    node.data._lead = kind === 'couple' ? (coupleW - ext0) / 2 : kind === 'split' ? step0 : 0;
  });

  // ── Branch-color annotation ───────────────────────────────────────────────
  // Parents with 2+ child-bearing spouses get a block of global color offsets
  // so different family groups never reuse the same rotation slots; each child
  // is colored by which spouse is its other parent. The color stops there: a
  // grandchild's edge is the plain tree edge again (#462, ADR 0032), matching
  // the BranchEdge shape markers, which only appear on a multi-spouse parent's
  // own child edges.
  let globalColorCounter = 0;
  const parentColorOffsets = new Map<number, number>();
  root.eachBefore((node) => {
    const cb = spousesWithKids(node.data.spouses);
    if (cb.length > 1) {
      parentColorOffsets.set(node.data.id, globalColorCounter);
      globalColorCounter += cb.length;
    }
  });
  root.eachBefore((node) => {
    if (!node.parent) { node.data._branchColor = undefined; return; }
    const parentData = node.parent.data;
    const parentCB = spousesWithKids(parentData.spouses);
    const idx = parentCB.length > 1 ? parentCB.findIndex((s) => s.id === node.data.otherParentId) : -1;
    const offset = parentColorOffsets.get(parentData.id) ?? 0;
    node.data._branchColor = idx >= 0 ? BRANCH_COLORS[(offset + idx) % BRANCH_COLORS.length] : undefined;
  });

  // ── d3 tree layout ────────────────────────────────────────────────────────
  const treeLayout = tree<ExtendedTreeNode>()
    .nodeSize([1, geometry.generationSpacing])
    .separation((a, b) => {
      const sibling = a.parent === b.parent;
      // Cards reaching left of the main card (#248) push the node right of its
      // neighbour: d3 passes siblings right-then-left, cousins left-then-right.
      const [left, right] = sibling ? [b, a] : [a, b];
      return columnSeparation(
        a.data._width || geometry.spreadExtent,
        b.data._width || geometry.spreadExtent,
        sibling,
        mirrorX,
        { sibling: geometry.minSiblingGap, branch: geometry.minBranchGap },
      ) + (right.data._lead ?? 0) - (left.data._lead ?? 0);
    });
  const even = arrangement === 'even' && !mirrorX && !cluster;
  let pedigreeGaps: PedigreeGap[] = [];
  if (even && orientation === 'up') {
    // A person with two parent families can't sit in fixed slots: keep Compact.
    const gaps = placePedigree(root, geometry);
    if (gaps) pedigreeGaps = gaps;
    else treeLayout(root);
  } else if (even) {
    placeBands(root, geometry);
  } else {
    treeLayout(root);
  }

  // Ancestors mode: collect max Y so rows can be inverted (deepest on top).
  let maxY = 0;
  if (orientation === 'up') {
    root.each((node) => {
      const y = node.y ?? 0;
      if (y > maxY) maxY = y;
    });
  }

  // ── Emit raw nodes and edges ──────────────────────────────────────────────
  interface RawNode {
    id: string;
    rawX: number;
    rawY: number;
    data: FlowNode['data'];
    isSpouseNode: boolean;
    /** A couple card or a partner join (#248); else a person card. */
    kind?: 'couple' | 'join';
  }
  const rawNodes: RawNode[] = [];
  const edges: FlowEdge[] = [];

  // ── Root room (#249) ──────────────────────────────────────────────────────
  // Left edges for the root's card and each partner card, or null to keep the
  // usual stack. A partner with children centres over them; each card keeps a
  // partner gap from the one before; partners without children follow the last.
  const rootPlan = ((): { mainX: number; spouseX: number[] } | null => {
    const spouses = root.data.spouses ?? [];
    if (!rootRoom || mirrorX || couples || spousesWithKids(spouses).length < 2) return null;
    const ext = geometry.spreadExtent;
    const step = ext + geometry.spouseGap;
    const centres = spouses.map((sp) => {
      const xs = (root.children ?? []).filter((c) => c.data.otherParentId === sp.id).map((c) => c.x ?? 0);
      return xs.length > 0 ? (Math.min(...xs) + Math.max(...xs)) / 2 : null;
    });
    const placed: number[] = new Array(spouses.length);
    let last = -Infinity;
    centres.forEach((c, i) => {
      if (c === null) return;
      placed[i] = Math.max(c, last + step);
      last = placed[i];
    });
    centres.forEach((c, i) => {
      if (c !== null) return;
      placed[i] = last + step;
      last = placed[i];
    });
    const first = Math.min(...placed);
    return {
      mainX: first - ext - 2 * geometry.spouseGap - ext / 2,
      spouseX: placed.map((c) => c - ext / 2),
    };
  })();

  const isSelectedFor = (personId: number, isRoot: boolean): boolean =>
    selectRoot ? isRoot : focusPersonId !== undefined && personId === focusPersonId;

  // Ids are settled after every card is placed (#13): a person can be reached more
  // than once (two brothers marry the same woman in turn, cousins marry), and React
  // Flow keys nodes by id, so a second card with the same id swallowed the first.
  // Cards get provisional ids here; the settle step below names the repeats
  // (`-again<n>`) and rewrites the edges.
  type Hier = typeof root;
  const pending = new Map<string, { key: NodeKey; stub: boolean }>();
  const mainTmp = new Map<Hier, string>();
  const spouseTmp = new Map<Hier, string[]>();
  // A couple card's partner has no card of their own: their key names the couple
  // card, so a repeat of the partner points there. Joins are named from the card.
  const aliasOf = new Map<string, string>();
  const joinTmp = new Map<Hier, string[]>();
  const joinOf = new Map<string, { main: string; n: number }>();
  const provisional = (key: NodeKey, stub: boolean): string => {
    const id = `tmp-${pending.size}`;
    pending.set(id, { key, stub });
    return id;
  };

  root.each((node) => {
    const personData = node.data;
    const d3X = node.x ?? 0;
    const rawY0 = node.y ?? 0;
    const rawY = orientation === 'up' ? maxY - rawY0 : rawY0;
    const isRootNode = !node.parent;
    const kind = partnerKind(personData);
    const mainX = isRootNode && rootPlan
      ? rootPlan.mainX
      : d3X - geometry.spreadExtent / 2 - (kind === 'couple' ? (coupleW - ext0) / 2 : 0);

    const mainId = provisional({ personId: personData.id, role: 'person', cluster }, !!personData.repeat);
    mainTmp.set(node, mainId);
    const spouseIds = (personData.spouses ?? []).map((sp, idx) =>
      provisional({ personId: sp.id, role: 'spouse', spouseIndex: idx, ofPartner: personData.id, cluster }, false));
    spouseTmp.set(node, spouseIds);
    if (kind === 'couple') aliasOf.set(spouseIds[0], mainId);

    rawNodes.push({
      id: mainId,
      rawX: mainX,
      rawY,
      data: {
        person: personData,
        isSpouse: false,
        isSelected: isSelectedFor(personData.id, isRootNode),
        ...(kind === 'couple' ? { partner: personData.spouses[0] } : {}),
      },
      isSpouseNode: false,
      ...(kind === 'couple' ? { kind: 'couple' as const } : {}),
    });

    // Partner joins (#248): one per marriage, centred in the gap before the
    // partner's card (partner 1's join sits in the gap after it).
    if (kind === 'split') {
      const gap = geometry.spouseGap;
      const ids = personData.spouses.map((sp, idx) => {
        const id = `join-${pending.size}-${idx}`;
        joinOf.set(id, { main: mainId, n: idx + 1 });
        const centre = idx === 0 ? mainX - gap / 2 : mainX + idx * step0 - gap / 2;
        rawNodes.push({
          id,
          rawX: centre - PARTNER_JOIN_SIZE / 2,
          rawY: rawY + cardDepth / 2 - PARTNER_JOIN_SIZE / 2,
          data: { person: { id: 0, name: '', photoMediaId: null, spouses: [] }, joinNumber: idx + 1, joinOf: [personData.id, sp.id] },
          isSpouseNode: false,
          kind: 'join',
        });
        return id;
      });
      joinTmp.set(node, ids);
    }

    // Spouse cards + connectors (a couple card holds its partner itself)
    if (kind !== 'couple' && personData.spouses && personData.spouses.length > 0) {
      const totalSpouses = personData.spouses.length;
      personData.spouses.forEach((sp, idx) => {
        // Pre-mirror frame: spouses extend left in mirrored trees so the
        // X-flip lands them to the right of their main card, same as normal.
        const spouseX = isRootNode && rootPlan
          ? rootPlan.spouseX[idx]
          : kind === 'split'
          ? (idx === 0 ? mainX - step0 : mainX + idx * step0)
          : mirrorX
          ? mainX - (idx + 1) * (geometry.spreadExtent + geometry.spouseGap)
          : mainX + geometry.spreadExtent + geometry.spouseGap + idx * (geometry.spreadExtent + geometry.spouseGap);

        rawNodes.push({
          id: spouseIds[idx],
          rawX: spouseX,
          rawY,
          data: {
            person: sp,
            isSpouse: true,
            spouseIndex: idx,
            parentPersonId: personData.id,
            ...(focusPersonId !== undefined ? { isSelected: sp.id === focusPersonId } : {}),
          },
          isSpouseNode: true,
        });

        // Connector color: multi-childbearing-spouse nodes color each lane by
        // spouse; otherwise plain, even on a branch-coloured child (#1180): the
        // child's line from its parent carries the branch, not its own marriage.
        const cbSpouses = spousesWithKids(personData.spouses);
        const multiSpouse = cbSpouses.length > 1;
        const cbIdx = cbSpouses.findIndex((s) => s.id === sp.id);
        const colorOffset = parentColorOffsets.get(personData.id) ?? 0;
        const connectorColor = multiSpouse && cbIdx >= 0
          ? BRANCH_COLORS[(colorOffset + cbIdx) % BRANCH_COLORS.length]
          : 'var(--color-tree-edge)';

        // Spouse cards always end up to the RIGHT of their main card on canvas
        // (mirrored trees pre-flip), so connectors always run right→left. Split
        // partners (#248): partner 1 is on the left, so its line runs into the
        // person; the two beside the person draw straight through their joins.
        const leftPartner = kind === 'split' && idx === 0;
        const lane = kind === 'split'
          ? (idx <= 1 ? { spouseIndex: 0, totalSpouses: 1 } : { spouseIndex: idx, totalSpouses })
          : { spouseIndex: idx, totalSpouses };
        edges.push({
          id: `${prefix}spouse-${personData.id}-${sp.id}-${idx}`,
          source: leftPartner ? spouseIds[idx] : mainId,
          target: leftPartner ? mainId : spouseIds[idx],
          type: 'spouse',
          style: { stroke: connectorColor, strokeWidth: 2, strokeDasharray: sp.hasChildren ? '0' : '5,5' },
          data: lane,
          sourceHandle: 'right',
          targetHandle: 'left',
        });
      });
    }

    // Parent → child edge
    if (node.parent) {
      const childData = node.data;
      const parentData = node.parent.data;
      const parentCB = spousesWithKids(parentData.spouses);
      const parentMultiSpouse = parentCB.length > 1;

      const parentSpouseIds = spouseTmp.get(node.parent) ?? [];
      const parentKind = partnerKind(parentData);
      let sourceId = mainTmp.get(node.parent)!;
      let shapeIndex = 0;

      if (parentKind === 'split') {
        // Each marriage's children drop from its own join (#248).
        const spouseIdx = childData.otherParentId ? parentData.spouses.findIndex((s) => s.id === childData.otherParentId) : -1;
        if (spouseIdx !== -1) {
          sourceId = joinTmp.get(node.parent)![spouseIdx];
          shapeIndex = spouseIdx;
        }
      } else if (parentKind === 'couple') {
        // The couple card: the line leaves its middle, where the two meet.
      } else if (parentMultiSpouse && childData.otherParentId && parentData.spouses) {
        // Multi-spouse: connect from the specific spouse so branches read apart.
        const spouseIdx = parentData.spouses.findIndex((s) => s.id === childData.otherParentId);
        if (spouseIdx !== -1) {
          sourceId = parentSpouseIds[spouseIdx];
          shapeIndex = spouseIdx;
        }
      } else if (orientation === 'down' && !parentMultiSpouse && parentCB.length === 1) {
        // Single child-bearing spouse: flow from the female partner. Use the
        // child-bearing list to skip non-child-bearing spouses, then look up
        // her real index so the node ID suffix is correct.
        const sp = parentCB[0];
        const spIdx = parentData.spouses?.findIndex((s) => s.id === sp.id) ?? -1;
        if (parentData.sex !== 'F' && sp.sex === 'F') {
          sourceId = parentSpouseIds[spIdx >= 0 ? spIdx : 0];
          shapeIndex = 0;
        }
      }

      edges.push({
        id: PARENT_EDGE,
        source: sourceId,
        target: mainId,
        type: parentMultiSpouse ? 'branch' : 'smoothstep',
        style: { stroke: childData._branchColor || 'var(--color-tree-edge)', strokeWidth: 2 },
        ...(parentMultiSpouse ? { data: { shapeIndex } } : {}),
        sourceHandle: orientation === 'up' ? 'top' : 'bottom',
        targetHandle: orientation === 'up' ? 'bottom-target' : 'top-target',
      });
    }
  });

  // ── Settle ids: a person reached again is a repeat card (#13) ─────────────
  // The service stubs a person it reaches a second time (cousins marry, so their
  // child sits under both parents). That stub is drawn as a faded repeat pointing
  // at the person's full card: their main card, else their first spouse card. A
  // spouse beside each of two partners (brothers marry the same woman in turn) is
  // a full card beside each, named by the partner.
  const fullFor = new Map<number, string>();
  for (const [id, p] of pending) if (!p.stub && p.key.role === 'person' && !fullFor.has(p.key.personId)) fullFor.set(p.key.personId, id);
  for (const [id, p] of pending) if (!p.stub && !fullFor.has(p.key.personId)) fullFor.set(p.key.personId, id);
  const finalId = new Map<string, string>();
  const againCount = new Map<number, number>();
  const repeatOf = new Map<string, string>();
  for (const [id, p] of pending) {
    const full = fullFor.get(p.key.personId);
    if (!p.stub || full === undefined) { finalId.set(id, nodeKeyToId(p.key)); continue; }
    const n = (againCount.get(p.key.personId) ?? 0) + 1;
    againCount.set(p.key.personId, n);
    finalId.set(id, nodeKeyToId({ ...p.key, again: n }));
    repeatOf.set(id, full);
  }
  for (const [alias, card] of aliasOf) finalId.set(alias, finalId.get(card)!);
  for (const [id, j] of joinOf) finalId.set(id, `${finalId.get(j.main)}-join${j.n}`);
  for (const n of rawNodes) {
    const full = repeatOf.get(n.id);
    if (full) n.data = { ...n.data, repeatOf: finalId.get(full)!, isSelected: false };
    n.id = finalId.get(n.id)!;
  }
  const edgeIds = new Set<string>();
  for (const e of edges) {
    e.source = finalId.get(e.source)!;
    e.target = finalId.get(e.target)!;
    // A parent line keeps its historical id shape: the source card, then the child
    // without the cluster prefix.
    if (e.id === PARENT_EDGE) e.id = `${prefix}edge-${e.source}-${e.target.slice(prefix.length)}`;
    let id = e.id;
    for (let k = 2; edgeIds.has(id); k++) id = `${e.id}-${k}`;
    edgeIds.add(id);
    e.id = id;
  }

  // ── Empty pedigree slots (#250) ───────────────────────────────────────────
  // Faint dashed slots for unknown parents in the Even ancestors chart, each
  // joined to its child by a dotted line routed like a real parent line (#306).
  // Gaps are never placed behind a repeat, so the child's full card is the one.
  const fullCardOf = new Map<number, { id: string; name: string }>();
  for (const n of rawNodes) {
    if (n.isSpouseNode || n.kind === 'join' || n.data.repeatOf) continue;
    const person = n.data.person as { id: number; name: string };
    if (!fullCardOf.has(person.id)) fullCardOf.set(person.id, { id: n.id, name: person.name });
  }
  for (const g of pedigreeGaps) {
    const y0 = g.depth * geometry.generationSpacing;
    const gapId = `${prefix}gap-${g.childId}-${g.slot}`;
    rawNodes.push({
      id: gapId,
      rawX: g.x - geometry.spreadExtent / 2,
      rawY: orientation === 'up' ? maxY - y0 : y0,
      data: {
        person: { id: 0, name: '', photoMediaId: null, spouses: [] },
        placeholder: true,
        // Who the slot is a parent of, so clicking it can add them (#305).
        gapOf: { childId: g.childId, slot: g.slot, childName: fullCardOf.get(g.childId)?.name ?? '' },
      },
      isSpouseNode: false,
    });
    const childCard = fullCardOf.get(g.childId)?.id;
    if (childCard) {
      edges.push({
        id: `${prefix}gapedge-${g.childId}-${g.slot}`,
        source: childCard,
        target: gapId,
        type: 'smoothstep',
        style: { stroke: 'var(--color-tree-edge)', strokeWidth: 1.5, strokeDasharray: '2,5', strokeLinecap: 'round' },
        data: { missing: true },
        sourceHandle: orientation === 'up' ? 'top' : 'bottom',
        targetHandle: orientation === 'up' ? 'bottom-target' : 'top-target',
      });
    }
  }

  // ── Mirror X (paternal/left focus tree) ───────────────────────────────────
  if (mirrorX) {
    for (const n of rawNodes) {
      n.rawX = mirrorLeftEdge(n.rawX);
    }
  }

  // ── Shift so the anchor person lands at (targetX, targetY) ────────────────
  let shiftX = 0;
  let shiftY = 0;
  if (shift) {
    const anchorId = shift.anchorPersonId ?? focusPersonId;
    const anchorNode =
      rawNodes.find((n) => !n.isSpouseNode && !n.data.repeatOf && (n.data.person as { id: number }).id === anchorId) ??
      rawNodes.find((n) => !n.isSpouseNode && (n.data.person as { id: number }).id === focusPersonId);
    shiftX = shift.targetX - (anchorNode?.rawX ?? 0);
    shiftY = (shift.targetY ?? 0) - (anchorNode?.rawY ?? 0);
  }

  const nodes: FlowNode[] = rawNodes.map((n) => ({
    id: n.id,
    type: n.data.placeholder ? 'pedigreeGap' : n.kind === 'couple' ? 'couple' : n.kind === 'join' ? 'partnerJoin' : 'person',
    position: { x: n.rawX + shiftX, y: n.rawY + shiftY },
    data: n.data,
    ...(n.data.placeholder || n.kind === 'join' ? { selectable: false, focusable: false, draggable: false } : {}),
  }));

  return { nodes, edges };
}
