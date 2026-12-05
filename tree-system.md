# Tree System Reference

This document maps the complete tree visualization system. **Keep it up to date when changing tree files.**

---

## File Map

### Core Files

| File | Role |
|------|------|
| `app/tree/page.tsx` | Main tree page — root/mode selection, search, export, sidebar wiring |
| `app/api/tree/route.ts` | GET `/api/tree` — builds full tree hierarchy server-side |
| `app/contexts/TreeContext.tsx` | `activeTreeId` + `activePermission` for multi-tree/shared tree access |
| `app/components/tree/types.ts` | All shared types: `TreeNode`, `Spouse`, `SiblingInfo`, `FlowNodeData`, etc. |

### Components

| File | Role |
|------|------|
| `app/components/tree/TreeVisualization.tsx` | React Flow wrapper — renders nodes/edges, handles fit-view. `nodeTypes` registers `person` + `personBar`. |
| `app/components/tree/PersonNode.tsx` | 104×152px portrait card with a 72px photo (104×168 with the Display menu's second name line; #184) (vertical orientation) with photo, status mark, name, dates (anatomy below) |
| `app/components/tree/PersonBarNode.tsx` | 188×44px compact bar card (horizontal orientation) — avatar chip + name + dates, then the age (when on) and status mark at the right end |
| `app/components/tree/PersonCompactNode.tsx` | 156×62px Vertical compact card (#379; 156×76 with the second name line) — a 4px sex-coloured line down the left edge (patterned in colourblind mode), the photo only when there is one (a 36px circle, 32px when the age or status mark is on; no initials), then the name (fitted by `fitCompactName`, clear of the 10px status mark in the top-right corner), the second name and the dates or fact; the age sits in the card's bottom-right corner, the dates line keeps its room free, and it is left out rather than push the dates off |
| `app/components/tree/personCardModel.ts` | Shared derivation (name abbreviation, initials, living status, shown age) consumed by both `PersonNode` and `PersonBarNode` so the two cards never drift |
| `app/components/tree/TreeCardLifespan.tsx` | Both cards' (and the descendants panel's) life span: the payload's `lifespan` through the shared `Lifespan` (#808). The standard card's lifespan line is 11px mono, like the bar card, and borrows 3px of side padding, so the widest case ("~1796 – ~1819", 77px; 86px if the mono font falls back and draws thin spaces full width) fits its 88px without an ellipsis (#934, #1215) |
| `app/components/tree/PersonSidebar.tsx` | Slide-in editor panel — inline edits, focus-person, photo display |
| `app/components/tree/BranchEdge.tsx` | Parent→child edge; colorblind shape markers (square/circle/triangle/diamond) |
| `app/components/tree/FanChart.tsx` | The fan chart (#376): one SVG of ring segments drawn from the Ancestors tree, with its own pan, wheel and pinch zoom, fit, hover tip and image export (no React Flow). See "Fan chart" below. |
| `app/components/tree/SpouseEdge.tsx` | Spouse connector; `data.laneAxis` = `'x'` (horizontal lanes, vertical layout) or `'y'` (vertical lanes, horizontal layout); lane offsetting for multiple spouses |

### Layout engine (pure, framework-free — `lib/tree/`)

| File | Role |
|------|------|
| `lib/tree/geometry.ts` | **Single source of truth** for card dimensions (portrait 104×152, bar 188×44), spacing constants, branch colors, focus canvas anchors, and the injectable `LayoutGeometry` (`DEFAULT_LAYOUT_GEOMETRY` = portrait, `HORIZONTAL_BAR_GEOMETRY` = bars). Everything that draws or measures cards imports from here. |
| `lib/tree/layout/columnEngine.ts` | `computeColumnLayout()` — THE one d3 column layout (widths, branch colors, birth-year sort, lineage splice, separation, mirror, anchor shift, node/edge emission). Parameterized by orientation/mirror/prefix and an injectable `geometry`; exports `columnSeparation()`, `mirrorLeftEdge()`, `layoutBounds(nodes, dims?)`, and `transposeToHorizontal()` (axis swap → bar layout). |
| `lib/tree/layout/standardLayout.ts` | `computeStandardLayout(root, mode, orientation)` — descendants/ancestors: one engine pass + ancestor-mode sibling injection; when `orientation==='horizontal'` runs with bar geometry then transposes to a left-to-right bar layout |
| `lib/tree/layout/focusLayout.ts` | `computeFocusLayout()` — focus view: three engine passes (left/right/center) + Pass 3/3b overlap correction + canonical-ID dedup + edge remapping |
| `app/components/tree/PedigreeChart.tsx` | The pedigree chart (#410): `PedigreeDrawing` (boxes and elbows, shared with the printed charts), `usePedigreeText` (b./m./d. lines), and the on-screen chart with pan and zoom from `useChartViewport.tsx` (shared with the fan). |
| `app/tree/TreePrintDialog.tsx` | PDF or print (#410 X1): the printed pedigree charts with continuation charts, or the chart on screen as one sheet; `lib/print/jpeg-pdf.ts` writes the PDF. |
| `lib/tree/hourglass.ts` | The hourglass's lower half (#409): `layoutHourglass()` (partner pills, descendant cards, edges), `partnerGroups()`, `isDirectChild()`. |
| `lib/tree/pedigree.ts` | The pedigree's pure geometry (#410): `layoutPedigree()` (every place kept, columns left to right), `pedigreeSheets()` / `outerAncestors()` (printed continuation charts), `pedigreeFrame()`. |
| `lib/tree/fan-views.ts` | The fan chart's research views (#394): `birthCountry()`, `topCountries()`, `fanBucket()`, `bucketFill()`, `keyBuckets()`, `summariseChecks()`. The key is `app/components/tree/FanKey.tsx`; the lookup is `app/tree/useFanFacts.ts` over `lib/services/fan-facts.ts`. |
| `lib/tree/fan.ts` | The fan chart's pure geometry (#376): `layoutFan()` (Ahnentafel slots, ring radii, empty slots), `fanParents()` (one parent family, Even slot order), `labelMode()` / `labelPlacement()` / `fitText()` (words by room, the right way up), `segmentPath()`, `lineTint()`. |
| `lib/tree/layout/registry.ts` | Layout-mode registry — one entry per display mode (`getLayoutMode(id)`, unknown → descendants). **Adding a new layout mode = one entry here + its compute module**; the renderer has no per-mode branching. |
| `lib/tree/keys.ts` | `NodeKey` codec — the single encoder/parser for node IDs (`person-42`, `person-42-spouse1-of7` (the spouse card beside person 7), `person-42-sibling`, `person-42-again1` (a repeat card, #13), `left-\|right-\|center-` cluster prefixes) and the canonical dedup identity (`canonicalNodeId`; a repeat card keeps its whole id, so focus dedup never folds it into the full card). No other file builds or parses these strings. |

### Hooks & Utilities

| File | Role |
|------|------|
| `app/components/tree/useTreeLayoutMode.ts` | THE one React layout adapter — dispatches to the mode registry and memoizes; returns `LayoutOutput` (nodes, edges, `bounds`, viewport `anchor`). Replaced the former per-mode hooks. |
| `app/components/tree/useTreeExport.ts` | JPEG export via `html-to-image` |
| `scripts/debug/test-focus-tree.ts` | CLI validation script for focus-mode layout — prints tree structures, per-pass layout output and edge-routing analysis against live DB data, running the REAL engine (`computeColumnLayout` / `computeFocusLayout`) rather than a simulation |

---

## Key Constants (`lib/tree/geometry.ts`)

All geometry constants live in **one module**, `lib/tree/geometry.ts`, imported by the layout engine, `PersonNode`, `TreeVisualization`'s fit-view math, and `DebugOverlay`:

```
PERSON_CARD_WIDTH  = 104    // px — portrait card width  (matches PersonNode inline style)
PERSON_CARD_HEIGHT = 152    // px — portrait card height (matches PersonNode inline style)
SECOND_NAME_LINE_HEIGHT = 16 // px — added to the card and to VERTICAL_SPACING by the second name line
BAR_CARD_WIDTH     = 188    // px — horizontal bar card width  (matches PersonBarNode)
BAR_CARD_HEIGHT    = 44     // px — horizontal bar card height (≥44 tap target)
SPOUSE_GAP        = 20      // px — gap between person and spouse card(s)
VERTICAL_SPACING  = 228     // px — distance between generations
MIN_SIBLING_GAP   = 60      // px — min space between siblings
MIN_BRANCH_GAP    = 140     // px — min space between cousins; also the Pass 3 side-tree gap

BRANCH_COLORS = ['#fb923c', '#34d399', '#a78bfa', '#2dd4bf', '#fbbf24']  // 5 rotating colors

FOCUS_Y   = 0               // canvas Y of the focus person
CENTER_X  = -52             // left edge of focus card in center tree (-(CARD_W/2))
INNER_GAP = 60              // px — Stage A fallback gap between center and side trees
```

`LEFT_X = CENTER_X - INNER_GAP = -108` and `RIGHT_X = CENTER_X + CARD_W + INNER_GAP = +108` are derived locally in `focusLayout.ts` as Stage A fallback anchors.

In Stage D (`stage: 'D'`), `LEFT_X`/`RIGHT_X` are bypassed — side trees are anchored at the parent's canvas position inside CENTER. The parent's Y in CENTER is `FOCUS_Y - VERTICAL_SPACING = -228`, so ancestors fan further up the canvas at `y = -228 - (depth-1) * VERTICAL_SPACING`. Pass 3 enforces `MIN_BRANCH_GAP` per y-level (cross-cluster pairs are different branches by definition) and skips nodes whose canonical ID is already in CENTER (they are removed by dedup anyway).

Initial fit-view zoom (`lib/tree/fitView.ts`):

```
READABLE_ZOOM = 0.7  // one value for every viewport; see fitViewWithAnchor below
```

---

## Core Types (`types.ts`)

```typescript
interface TreeNode {
  id: number;
  name: string;
  photoMediaId: number | null; // Media.Id of primary photo; null = no photo
  focalX?: number;         // 0–100, default 50
  focalY?: number;
  focalRadius?: number | null;
  sex?: string | null;
  lifespan?: TreeLifespan; // display years { birth, death, deceased }; cards render it
                           // through <Lifespan preformatted> (TreeCardLifespan, #808)
  age?: number | string;   // "6mo" for infants
  spouses: Spouse[];
  otherParentId?: number;  // other parent's ID (multi-spouse branch tracking)
  children?: TreeNode[];   // descendants mode
  siblings?: SiblingInfo[]; // ancestor mode root only
}

interface Spouse {
  id: number; name: string; photoMediaId: number | null;
  focalX?: number; focalY?: number; focalRadius?: number | null;
  sex?: string | null; lifespan?: TreeLifespan; age?: number | string;
  hasChildren: boolean;    // whether to draw spouse connector
}

interface SiblingInfo {
  id: number; name: string; photoMediaId: number | null;
  focalX?: number; focalY?: number; focalRadius?: number | null;
  sex?: string | null; lifespan?: TreeLifespan; age?: number | string;
  connectingParentId: number;  // which parent to draw the sibling edge from
}

// Focus mode only — a TAGGED UNION on `stage`:
//   Stage 'A': focus has no parents → CENTER rooted at the focus person, no side trees.
//   Stage 'D': at least one parent → CENTER rooted at the father (or mother if no
//              father); mother is his spouse; focus + siblings are d3 children.
type FocusTrees =
  | { stage: 'A'; center: TreeNode; focusPersonId: number }
  | {
      stage: 'D';
      left: TreeNode | null;          // paternal ancestor chain terminating at the father (leaf)
      right: TreeNode | null;         // maternal ancestor chain terminating at the mother (leaf)
      center: TreeNode;
      focusPersonId: number;
      leftParentId: number | null;    // father's id (anchor for LEFT side tree)
      rightParentId: number | null;   // mother's id (anchor for RIGHT side tree)
    };
```

### API Response (`/api/tree`)

```typescript
interface TreeData {
  tree: TreeNode;                             // root with full hierarchy
  roots: { id: number; name: string }[];      // people with no parents
  currentRootId: number;
  currentMode: 'descendants' | 'ancestors' | 'focus';
  suggestedMode: 'descendants' | 'ancestors' | 'focus';
  parents: { id: number; name: string }[];    // parents of current root (nav links)
  allPeople: {
    id: number; name: string;
    isRoot: boolean; isLeaf: boolean;
    hasAncestors: boolean; hasDescendants: boolean; isIsolated: boolean;
  }[];
  focusTrees?: FocusTrees;                    // populated only when mode === 'focus'
}
```

---

## Data Flow

```
User picks root / mode
        ↓
page.tsx: fetch /api/tree?id=<rootId>&mode=<mode>&treeId=<activeTreeId>
        ↓
route.ts:
  1. Auth + tree-access check
  2. Load all people, families, FamilyPerson, primary photos into maps
  3. Build TreeNode recursively via buildNode() or buildAncestorNode()
     — tracks visited IDs to prevent cycles
     — attaches spouses, children/parents, siblings (ancestor mode)
     — computes age, lifespan years, photoMediaId (media id, not URL), focal points
  4. Return TreeData
        ↓
page.tsx: setTreeData(response)
        ↓
TreeVisualization renders
        ↓
useTreeLayoutMode(mode, {tree, focusTrees}) → registry → computeStandardLayout / computeFocusLayout → computeColumnLayout:
  1. d3.hierarchy() on TreeNode
  2. Compute each node's total width (person + all spouses × card+gap)
  3. Assign branch colors: only the direct children of a parent with two or more partners
     are coloured (by their other parent; a childless marriage still takes its colour, ADR
     0059); grandchildren revert to the plain edge (#462, ADR 0032); global color offsets
     prevent reuse
  4. d3.tree().nodeSize(...).separation(...) positions nodes
  5. Ancestor mode: invert Y so ancestors are above
  6. Emit FlowNodes (PersonNode) + FlowEdges (BranchEdge, SpouseEdge)
        ↓
React Flow renders nodes and edges
```

---

## Tree Modes

### Descendants (default)
- Root at **top**, children flow **downward**
- Parent-navigation buttons shown above tree
- Auto-suggested when root person has children

### Ancestors
- Root at **bottom**, parents flow **upward** (Y-coordinates inverted)
- Siblings of root shown at same generation level
- Auto-suggested when root person has parents but no children (is a leaf)

### Focus
- Shows the focus person's **full ancestry on both sides** (paternal left, maternal right) with their **own descendants in the center**
- Three independent d3 subtrees are computed and joined on a single canvas — see [Focus Layout Algorithm](#focus-layout-algorithm-usefocustreelayoutts) below
- Auto-suggested when the focus person has both parents and children

### Orientation (vertical ⇄ horizontal) — *not a mode*
Orientation is an **orthogonal layout input**, not a registry mode: the Display
menu's **Layout**, `TreeOrientation` in `lib/tree/geometry.ts`. `'vertical'` is
Vertical picture (the portrait `PersonNode`; the saved value predates the compact
card and keeps its name), `'compact'` is Vertical compact (`PersonCompactNode`,
#379) and `'horizontal'` is the bar card (`PersonBarNode`, 188×44) laid out
left-to-right. `cardSize(orientation, secondName)` is the one footprint lookup
(fit view, chart-edge stub, Even slots, debug overlay).

- **Vertical compact (#379)** runs the vertical layout with its own geometry
  (`layoutGeometry({ compact: true })`: 156px spread, 44px between rows at Normal,
  36 / 68 at Tight / Roomy; Tight stops at 36 so the parent stubs still clear; the
  picture card's sibling, cousin and partner gaps), then `toCompactCards()` retypes
  `person` → `personCompact` and `pedigreeGap` → `pedigreeGapCompact`. Focus view
  does the same after its three passes. Every mark (step tag on the top edge,
  stacks, marriage numbers, repeat pill, twin and relate badges, outlines, slots and
  stubs) carries over; `markTwinCards` and `snapParentDrops` treat it as a vertical card.
- **Compact names**: `fitCompactName` measures with the page's real font on a
  canvas. 13px when every unbreakable run fits the column (131px with no photo,
  89 to 95px beside one, 12px less with the status mark on) and the name takes
  two lines; else the largest size down to 11px (quarter pixels) that does; else
  13px on three; a word too long for 11px gets 12px and a soft hyphen where it
  fits. Hard hyphens are breaks. Zoomed out (below 0.6) the dates go and
  `fitZoomedOutCompactName` grows the name up to 16px in three lines.
- **Colourblind edge line**: with colourblind mode on, the left edge line's
  pattern marks sex too: long dashes for men, short dashes for women, dots for
  non-binary, solid when unknown (owner's choices on #379). In dark mode the line
  mixes in the text colour for contrast.

- Threaded as `orientation` through `TreeLayoutInput` → `useTreeLayoutMode` →
  `computeStandardLayout`. Horizontal runs the same column engine with
  `HORIZONTAL_BAR_GEOMETRY`, then `transposeToHorizontal()` swaps `(x,y)→(y,x)`
  (spouses stack vertically) and retypes nodes to `personBar`. Generations always
  run oldest to youngest from **left to right**, as in Focus: the root sits on the
  left in descendants (`placement: 'left'`) and on the right in ancestors
  (`placement: 'right'`), and the anchor pins it to that viewport edge. Nothing
  passes `mirror: true` any more; the option stays on `transposeToHorizontal`.
- **Edge handles are chosen by the endpoints' final X**, not a fixed rule: an
  edge routes from whichever side faces the other node. `PersonBarNode` therefore
  carries a four-sided handle set (source+target on left/right, plus top/bottom
  for spouses).
- **Zoomed-out bars** mirror `PersonNode`: below the zoom threshold the bar drops
  the date and lets the name wrap to two lines at a scaled size
  (`getZoomedOutFontSize`, shared via `personCardModel`). Threshold + date color
  are dev-tunable via a `Debug · bar` block in `TreeDisplayControls` (dev-only).
- **Focus follows the orientation too (#337, option A).** `computeFocusLayout`
  takes `orientation`: horizontal runs the same three passes with bar geometry
  (pre-transpose a bar spans `BAR_CARD_HEIGHT` across and `BAR_CARD_WIDTH` along
  the generation axis, so Pass 3/3b use that width), then `transposeToHorizontal`
  without the mirror. Ancestors sit left of the focus person and descendants
  right, the paternal side above and the maternal below, and partners stack under
  the person as in the other horizontal views. The toggle is never disabled and
  entering focus no longer switches the session to vertical.
- UI: a Vertical picture / Vertical compact / Horizontal segmented control, stacked, in `TreeDisplayControls`, between
  Direction and Depth. At lg and up the control bar's Display menu (`TreeControlBar`,
  #71) opens it in a white popover, and below lg the header's Display button opens the same component in a bottom sheet
  (`Sheet below="lg"`, #936), so every display setting is reachable at every width. State lives in `useTreeData`, persisted to
  `localStorage['tree:orientation']`. The buttons' active/`aria-pressed` state
  tracks `orientation` even while disabled in focus, so the control always
  reports the layout actually on screen.

### Auto-Suggestion Logic (`route.ts`)
- Leaf + not root → ancestors
- Root + not leaf → descendants
- Leaf + root + spouse has connections → ancestors
- Person with both parents and descendants → focus
- Otherwise → keep current mode

---

## Layout Algorithm (`lib/tree/layout/columnEngine.ts` via `standardLayout.ts`)

One engine pass (`computeColumnLayout`) does, in order:

1. Build `d3.hierarchy` from `TreeNode`
2. Sort children at every level by `birthYear` (ascending; descending for mirrored trees; unknown years last; stable)
3. (Focus mode only) mark the lineage path and splice the lineage child to the requested edge of its sibling group
4. Attach `_width` to each node: `personCardWidth + spouses.length × (cardWidth + SPOUSE_GAP)`
5. Assign global color offsets and `_branchColor` (per-branch):
   - A parent with two or more own partners assigns a colour to each marriage, in marriage order, childless ones included (ADR 0059), and each child takes its marriage's by `otherParentId`
   - Only those direct children carry it; grandchildren are plain (#462, ADR 0032)
   - Spouse connectors are plain too, even a coloured child's line to their own spouse
     (#1180); only a multi-spouse parent's own lanes are coloured, one per partner
6. `d3.tree().separation()` uses `columnSeparation()` (`_width` values + sibling/branch gaps; sibling vs cousin argument order and mirror handling live in that one exported function)
7. Emit person + spouse cards and spouse/parent-child edges; orientation `'up'` (ancestors) inverts Y and flips edge handles
   - Marriage joins (#304, downward trees): each marriage with a child shown gets an unmarked `marriageJoin` node (`MarriageJoinNode`, `data.joinOf`) on its own spouse lane, centred in the gap before that partner's card (set after mirroring, from the cards). That marriage's children's lines leave from it, carrying `data.joinDepth` so `BranchEdge` runs the bus below the parents' row. A child with one known parent (no `otherParentId`, or one not among the partners) keeps the line from the parent's card, with no branch colour or shape (`data.oneParent`, #309 fix A), so it reads as neither marriage's child. Starting on one card already says "this parent's alone", so the line is solid; it is dashed only where a sibling drops from one of the parent's marriage joins, since a solid line on that shared bus would merge with theirs. A parent drawn with no partner keeps solid lines. Ancestors are unchanged
   - Compact ancestors (#307, orientation `'up'`, no cluster, and not an Even pedigree chart): each card with an unknown parent (by `parentSlots`, the Even chart's father/mother order), inside the chart's depth and never on a repeat, gets a `parentStub` node (`data.placeholder` + `data.stub` + `gapOf`) in the generation gap above it, a quarter of the way along the card for the father and three quarters for the mother. It takes no layout room; `ParentStubNode` draws a dashed stub ending in a miniature card outline that editors can click to add the parent, as an Even slot (#305). Slots, stubs and the finder they open say "Add a parent for …" and never set the new parent's sex: the side only places the card and picks the family slot (Partner1 or Partner2)
8. Root room (#249, descendants only, `rootRoom`): when the start person has two or more partners with children, each such partner's card centres over their own children (kept a partner gap apart, in partner order: the tree service lists a person's partners, and so their children, in marriage order, earliest first, with an undated marriage keeping its stored slot (`inMarriageOrder`, #348)), partners without children follow the last, and the start person sits just before the first partner. One partner keeps the usual stack. This applies at every Spacing step
9. Settle ids (#13): cards are emitted under provisional ids, then named. A spouse card names its partner (`-of<partner>`), so a woman who married two brothers in turn stands in full beside each. A person the service reached a second time (`TreeNode.repeat`, pedigree collapse: cousins marry, so their child sits under both) becomes a repeat card, `-again<n>`, with `data.repeatOf` = the id of their full card (their main card, else their first spouse card). Edges are rewritten to the settled ids
10. Optional mirror (`mirrorLeftEdge`) and anchor shift

`computeStandardLayout` then injects ancestor-mode sibling nodes + dashed sibling edges on top of the engine output.

---

## Focus Layout Algorithm (`lib/tree/layout/focusLayout.ts`)

The focus view builds three d3 subtrees (Stage D architecture), positions them on a shared canvas, then deduplicates nodes that appear in multiple trees.

### Three subtrees (Stage D)

| Subtree | Root | Mirror | Anchor person | Anchor canvas position |
|---------|------|--------|---------------|------------------------|
| Center | Father (focus's father) | No | Focus person | `(CENTER_X, FOCUS_Y) = (-48, 0)` |
| Left (paternal) | Topmost paternal ancestor | Yes (X-flipped) | Father (leaf) | Father's position in CENTER `≈ (CENTER_X - sibling_offset, -228)` |
| Right (maternal) | Topmost maternal ancestor | No | Mother (leaf) | Mother's position in CENTER `≈ (CENTER_X + 124, -228)` |

CENTER is a normal d3 descendants tree rooted at the **father**; the mother is the father's spouse; their children (focus + siblings) are d3 children. Focus + siblings + descendants all live in CENTER. With `lineageOrder='last'`, the focus child is sorted last in d3 so siblings land to the LEFT of the focus card.

LEFT and RIGHT are **pure ancestor chains** terminating at each parent. They contain no focus person and no siblings. Each side tree's parent-leaf is deduplicated against CENTER (CENTER wins), so only the ancestor portion above the parent stays visible.

**Trade-off:** Both parents end up on the side of focus where siblings landed in d3's natural sort, so the strict paternal-left / maternal-right symmetry is partially lost. With no siblings the parents flank focus normally as a couple at `y = -228`.

### Layout passes

**Pass 1 — Center tree (`lineageOrder='last'`)**
Run `computeColumnLayout` on CENTER. The shift anchor is the focus person, so focus lands at `(CENTER_X, FOCUS_Y)`. The father — being one d3 generation above focus — lands at `(some x, FOCUS_Y - VERTICAL_SPACING) = (?, -228)`. Mother lands one card-width + spouse-gap to the right of the father.

**Pass 2 — Side trees anchored at parent positions**
After CENTER is laid out, find each parent's canvas position inside CENTER. Run `computeColumnLayout` on LEFT/RIGHT with the parent as the anchor person and the parent's CENTER position as the target. The parent-leaf overlaps its CENTER duplicate exactly, ready for dedup. Ancestors above each parent fan further up the canvas at `y = -228 - (depth-1) * VERTICAL_SPACING`.

**Pass 3 — Per-y-level overlap correction**
For each side-tree node that shares a y-level with CENTER nodes, ensure ≥`MIN_BRANCH_GAP` horizontal separation; otherwise shift the offending side tree outward by the worst-case overlap. Side-tree nodes whose canonical ID already exists in CENTER (the parent leaves) are skipped — they are removed by dedup and counting them produces a false overlap.

**Pass 3b — LEFT ↔ RIGHT separation**
Pass 3 only separates each side tree from CENTER; on rows where CENTER has no nodes (typically the grandparent rows) the two side trees could still overlap each other, because the Stage D anchors (the two parents, adjacent as a couple) sit only one card apart. Pass 3b enforces `MIN_BRANCH_GAP` between LEFT and RIGHT per shared y-level, splitting the correction evenly (LEFT shifts further left, RIGHT further right — both directions can only widen the CENTER gaps enforced by Pass 3).

### Deduplication

Priority: **CENTER > LEFT > RIGHT**. The father (leaf of LEFT) and mother (leaf of RIGHT) are both in CENTER, so CENTER's copies win and the side-tree leaves are removed.

Dedup only removes copies from another subtree. Inside one subtree, a spouse card beside a second partner keeps its own id (`person-<id>-spouse<n>-of<partner>`, no cluster prefix), as in descendants (#13): a woman who married brothers in turn stands beside each. Edges and `repeatOf` follow the kept id.

### Mirror / spouse handles

The left tree is x-flipped so it fans leftward. After the flip, spouse cards end up to the **right** of their main node, same as the non-mirrored trees. Spouse edges therefore always use `sourceHandle: 'right'` → `targetHandle: 'left'` regardless of which subtree they come from.

### Lineage child ordering (`lineageOrder` parameter)

`computeColumnLayout` accepts `lineageOrder: 'first' | 'last'`:

- `'first'` (default; LEFT/RIGHT side trees): the child on the path to the focus person is sorted **first** — d3 places it at the innermost (toward canvas center) x-position. After the mirror flip on the left tree, innermost = rightmost on canvas = closest to center. Side trees in Stage D don't actually contain the focus person, so this is a no-op for them.
- `'last'` (Stage D CENTER): the focus child is sorted **last** so siblings land in the LEFT of focus in d3's x ordering. This keeps the focus person's spouses (e.g. Susan adjacent to Linda) close to the focus card rather than separated by the sibling group.

### `stage` discriminant

`FocusTrees.stage: 'A' | 'D'` — set by the API. `'D'` (at least one parent exists): CENTER is rooted at the father, side trees anchor at parent positions, `lineageOrder='last'`. `'A'` (no parents): CENTER is rooted at the focus person and `computeFocusLayout` returns after Pass 1 — no side trees, no dedup.

---

## Near-child drop snap (#15)

`getLayoutMode(...).compute` runs every mode's output through `snapParentDrops` (`lib/tree/layout/snapDrops.ts`). When one of a parent's children sits within `SNAP_TOLERANCE` (24px) of the parent's middle, and that point is still under the parent's card, every line from that parent gets `data.snapTo` and `BranchEdge` (registered for `smoothstep` too) drops from there instead, so the two stalks no longer sit side by side as a wiggle. Cards never move. Measured on the synthetic tree (2026-11-25): one such pair, a 20px jog (11px in bars).

## Repeat cards (#13)

A repeat card (`FlowNodeData.repeatOf` set) is drawn faded with a dashed outline (`.tree-card--repeat`) and an "Also in this tree" chip above it (`RepeatPill.tsx`). The chip, and a click anywhere on the card, pans to the full card (`useJumpToCard`, at least `READABLE_ZOOM`). A repeat opens no sidebar, so it has no Add or Edit of its own, and never shows the selected outline. Its lines still go to its own place in the tree, so every person's parents stay directly above them. Locked mockup: option B in every view (issue #13).

The same person on two full cards (a woman who married brothers in turn stands beside each) carries `FlowNodeData.twins`, her other full cards, set after every layout mode by `markTwinCards` (`lib/tree/layout/twinCards.ts`, from `getLayoutMode`). Each card shows `TwinBadge` (`RepeatPill.tsx`): a small two-people button (`Users` icon) on its top-right corner, named "{name} is also beside {partner}. Show that card", that pans to the first twin like the repeat pill. Repeat cards, faded step cards and empty slots never count. Selecting either card already outlines both.

## Past the chart's edge (#367)

Since #308 a double-click keeps the view, so nothing on a Descendants chart led up to the start person's parents, nor on an Ancestors chart down to their children. The chart-edge stub (`ChartEdgeStubNode`, node type `chartEdgeStub`, id `chart-edge-stub`) fills that gap. The tree service sends `TreeData.rootParentFamilies` (the start person's parent families, birth first; `kind` is their link to it, a family with any non-birth link named by that link; `rootOn` is its first-listed partner) and `TreeData.rootChildren` (their own children, not stepchildren, oldest first, each with the other parent). `TreeVisualization` adds the node after decoration (`chartEdgeStubNode`), so it is no layout input and never reaches the relationship shortcut: a dashed stub and pill above the Descendants start card, below the Ancestors start card, or, horizontally, to its left in Descendants and its right in Ancestors, in the empty gap past the chart's edge. Not in Focus, nor in an exported image. Up: the pill names the parents ("Abe & Ida") and re-roots on `rootOn`, keeping the view, the same as a double-click on them; with several parent families it opens a menu of them (never chosen by sex). Down: "Children · n"; an only child goes straight there, several open a list with the birth year and other parent. Locked choices: A, P1 and D1 on #367.

## Fan chart (#376)

The Chart menu's Fan chart draws the Ancestors tree (`TreeData.tree` in ancestors mode, never depth-pruned; the fan has its own Generations) as rings around the start person, in `FanChart` instead of `TreeVisualization`. `lib/tree/fan.ts` numbers slots the Ahnentafel way (1 the centre, 2n and 2n + 1 its parents) and splits each ring evenly: a half circle over the top by default (first parent's side on the left), which Display's Angle widens from 180° to 270° in 5° steps, past the horizontal on each side, or a full circle from Display (first parent's side the left half). The centre is a whole circle in either shape. Ring widths are 84 (the centre circle: the photo, the name on two lines split near the middle by `centreNameLines`, the years), 74, 78, 96, 96, 70, 60. With two or more parent families the fan shows one: the first with no non-birth link, else the first listed (the tree service tags ancestors-mode parents with `parentFamily`, the index of the child's parent family, only when there are several, and `parentLink` for an Adoption, Foster, Step or Guardian link). Within it, slot order is the Even pedigree's (`parentSlots`): the record's order, a woman listed before a man goes second, a lone woman takes the second slot. A non-birth parent's segment gets a dashed outline and the link in words in the tip and the segment's name; a repeat (#13) is faded and has no parents. Words along the ring turn to read anticlockwise below the horizontal in the full circle, so they aren't upside down, at the same angle in every ring; the half fan never turns, so its overhang reads on from the segments above. Words follow the room a segment has (`labelMode`): name and years along the ring (bent to the arc on SVG `textPath`s in the first four rings, `labelArc`; a name that doesn't fit takes two lines, given name then the rest, or in the fourth ring up to three evenly split, `splitName`), then name and years reading outward, then the given name (with the last word of the name under it in the fifth ring, when there's room for two lines), then none (hover, tap or focus shows the tip). Colour: Family lines tints each grandparent's wedge (`BRANCH_COLORS` 0 to 2 and a sky blue), lighter outward; parents stay plain. Empty slots (`treeShowGaps`, contribute and up only) are one ring out from a known, non-repeat person and open the same `GapParentFinder` as the Even chart's slots; on hover or focus one turns solid with a + and a tip, like an Even slot. The selected outline is drawn over every segment, so neighbours don't hide its edges. A click selects (the person panel opens, its second button reads "Centre the fan here"), a double-click re-roots the fan, Enter selects a focused segment. A right-click, the context-menu key or Shift+F10 on a focused segment, or a long press opens the cards' person menu (#257; segments carry `data-person-id` for `usePersonMenuGestures`), without Check relation; its Focus here reads "Centre the fan here" and re-roots the fan, and is left out for the centre person. Bring into view and the corner Fit button re-fit it. Export JPEG captures the whole fan at zoom 1 through `useTreeExport().exportWith`, centre photo included and empty slots left out: the photo is an HTML layer over the SVG that follows the view, not a `foreignObject`, which exported cut in half. Locked choices: S1, G1, P1, C1, K1, M1 and E1 on #376.

Research colour views (#394; locked V1, B1, S1, N1, R1, M1, with symbols and badges only in colourblind mode). Display's Colour is a radio list in two groups: Looks (Family lines, Plain) and Research (Birth country, Sourcing, Photos, Notes, Research helps). A research view fetches `GET /api/tree/fan-facts` once per tree (`useFanFacts`; again after an edit), and Research helps also reads the data checks list (confirmed problems left out). `lib/tree/fan-views.ts` buckets each person: Birth country is the five most common countries in the fan plus Other, from the birth place's gazetteer chain or else its last comma part (`birthCountry`); Sourcing is the share of facts sourced in four steps, the same counts as `SourcingMeter`; Photos and Notes count in four steps (0, 1, 2 to 4, 5+); Research helps takes the first of Problem to fix (an impossible check), Worth a look (unlikely or unreadable), In an open case (Parents to find was dropped: a missing parent is the empty slot the fan already draws). Colours are the `--fan-*` tokens in `globals.css`. `FanKey` sits top left (a folding pill at the bottom on a phone) with a count per row; hovering or focusing a row fades everyone else, a click pins it. In colourblind mode segments also carry the Research helps symbol or the photo or note count in their outer corner, and the key draws the symbols. The tip and the person panel (`FanPanelNote`) say the value in words, the panel with links to the data check or case. A research view's JPEG adds a heading and the key below the fan.

## Hourglass (#409)

The Chart menu's Hourglass draws the fan chart's half circle (Family lines and the research views work as on the fan) with the centre person's descendants under it as cards, laid out by `lib/tree/hourglass.ts` around (0, 0), the middle of the fan's centre circle. The lower half is a second fetch, the Descendants tree for the same person (`useExtraTree`, sharing the tree page's cache). Strictly direct descendants (owner, 2026-12-04): birth and adopted children only. The tree service tags a descendants-mode child with `childLink` (Adoption, Foster or Guardian) when the link to the parent above isn't by birth; `isDirectChild` drops step-children (`step`), foster and guardian links with everything below them. An adopted child's card has a dashed edge, a dashed outline and the word Adopted. The centre person's partners who share children get a pill ("with David Marsh · m. 1975") in partner order (ADR 0058) with those children under it; children with no matching partner go last without a pill. Descendants' own partners are left to the person panel. A card's name goes on two lines, split near the middle, when it doesn't fit one (`hourglassNameLines`), and that card grows a line; rows are spaced for the tallest card. Display has two Generations sliders: up 2 to 7 (`treeHourglassUp`, absent = 4) and down 1 to 4 (`treeHourglassDown`, absent = 2, or 1 on a phone). Direction is fixed: Descendants, Ancestors and Focus are all disabled with "The hourglass always shows ancestors and descendants". Click selects, double-click re-centres, the panel's button reads "Centre the hourglass here". Locked choices: H1, G1, P1 (no step-children), K1 on #409.

## Pedigree (#410)

The Chart menu's Pedigree draws the Ancestors tree as boxes, the start person on the left and each generation a column to the right, father above mother (`fanParents`, the fan's slot order). Every place is kept in the binary layout, so a box's height says its generation. Inner columns' boxes show the name and b./m./d. lines with date and place (marriage on the father's box, from `GET /api/tree/pedigree-facts`, `usePedigreeFacts`); the outer column, and every box in Display's Years only, shows the name with years and birthplace. Ahnentafel numbers sit in each box's corner (Display toggle). A non-birth parent gets a dashed edge, a dashed outline and the link in words; empty places (contribute and up) are small dashed boxes that open `GapParentFinder`. An outer box whose line goes on has a › that re-centres the chart on that person. A name or a b./m./d. line that doesn't fit takes two lines (`fitPedigreeBox`: the name first, then the lines in order) while the box, grown about its centre so the elbows still meet it, stays within its place's `room`; what can't take a second line is cut to fit. Generations is a slider, 3 to 7 (`treePedigreeGenerations`, absent = 4, or 3 on a phone), whose top is the start person's known line (`pedigreeGenerationLimit`: as far back as anyone is known through `fanParents`, one more when empty places show); a stored choice past it draws at the limit and is kept for a longer line. On a phone the boxes are narrower and always show names and years. The direction switch is off with nothing selected while a fan, hourglass or pedigree is on (each draws its own direction), with the chart's reason as the tip.

Export is a menu (#410 X1): Image (JPEG), as before, and PDF or print…, a dialog with Chart (Pedigree, or the chart on screen), Paper (Letter, A4, Legal; Letter for English, A4 otherwise), Orientation (landscape by default), Generations per page (4 or 5), Continuation charts, Title block and Places in boxes, a page preview, and Cancel, Print… and Save PDF. The printed pedigree is numbered charts: chart 1 for the start person, then one for each outer-column person whose line goes on, in order (`pedigreeSheets`, at most 64); each starts its numbers again at 1, names the chart and number it continues, and marks its own outer boxes "▸ N". Each page is drawn off screen in black on white and made into a JPEG; Save PDF writes those into a PDF (`jpegPdf`, no library), and Print… hands the same pictures to the browser's print dialog with a matching `@page` size. The chart on screen prints as one page fitted to the paper, from the same capture as its image export.

## Another marriage not drawn (#349)

The tree follows one bloodline, so a partner's other marriages (and step-children) are not drawn. The service flags a partner `Spouse.otherMarriage` when their person has another family that isn't drawn on this chart (`markOtherMarriages` in `lib/services/tree.ts`: a family with a different partner counts unless that couple appears together anywhere in the payload; a family with no other partner counts when it has a child who isn't on the chart). The partner card (portrait and bar) then shows two card edges behind it, up and to the right (`OtherMarriagesStack`, `.tree-card-stack`), adding no text and no width. The stack is a real button named "Show {name}'s other marriages" that re-roots the tree on that partner, the same as a double-click. Not on repeat cards. Locked choice: C3 on #309.

With the Display menu's "Show partners' other marriages" (#350, descendants only, `treeStepFamilies`, off by default) those marriages are drawn instead. The service sends each one with a known partner as `Spouse.otherFamilies` (the partner and their children, one level deep; a child already on the chart comes as a repeat). `withStepFamilies` (`lib/tree/layout/stepFamilies.ts`) folds them into the tree before layout: the other spouse becomes an extra partner card right after the partner it married (`Spouse.stepOf`). Since #366 (N1) the switch owns only that spouse and their dashed line; the marriage's children are the person's implied stepchildren and belong to "Show step-children". When they are drawn, `withStepFamilies` moves their line (`otherParentId`) from the partner to that other spouse, so they hang from the other spouse's card as #350 first drew them; with "Show step-children" off only the other spouse shows. The column engine then treats them as any partner, except that the other spouse sits on the middle lane on its own dashed line from the partner, its children hang on dashed lines from that spouse's own card (a drop from the marriage's join could land on a sibling's line, such as a one-parent child's), its lines carry no branch colour or shape, and the person's own lanes and colours ignore it. The cards are `.tree-card--step` (dashed outline, faded photo, full-contrast text), a click opens them in the panel like any card and a double-click re-roots on them. The partner's stack hint goes, since its marriages are drawn. Locked choice: C5 on #309.

A person's own stepchildren (ADR 0058) are recorded or implied. Recorded ones come from the child link's per-partner relationship (#982, FTM's `_FREL` / `_MREL`). Implied ones (#366, `impliedStepChildrenOf` in `lib/services/tree.ts`) are each spouse's children from their other families who aren't the person's own, nor recorded as the spouse's own stepchild there, and who pass the timing guard (`countsAsStepChild`, `lib/tree/stepChildGuard.ts`): a child born before or during the marriage counts, one born after a recorded divorce or annulment (`getFamilyEndDates`) or after the spouse's later marriage began doesn't, and an unreadable or overlapping date counts. They are `TreeNode.step` with `otherParentId` = that spouse, drawn exactly like recorded ones. The Relationship tool applies the same guard: a spouse's child who fails it is "Child of a former spouse" (and the other way, "Parent's former spouse") instead of a step-relation. In `buildNode`, `childLinksOf` lists each child once: a child recorded in two of the person's families (an FTM export lists a mother's children in her own partnerless family and again in her marriage, `Step` to the stepfather) is drawn from the family where neither partner is a step-parent, else the first. A child who is the person's stepchild there is `TreeNode.step` with `otherParentId` = the birth parent, so it hangs faded on a dashed line from that partner's card, as #350's step-children do. They are drawn only with Display › "Show step-children" on (`treeStepChildren`, descendants and focus, off by default); off, `withoutStepChildren` (`lib/tree/layout/stepFamilies.ts`, applied in `getLayoutMode`) drops them and everything below them before layout and gives the partner they hang from (their birth parent) the stacked-card hint (`otherMarriage`), so the hidden children are still signalled. Known gap: with "Show partners' other marriages" also on and that partner having another undrawn marriage, `withStepFamilies` draws that marriage and clears the hint; a child the couple share still drops solid from their join. A child who is only the partner's stepchild drops from the person alone (the solid one-parent line), since the partner isn't their parent.

Line rule (ADR 0058, after the #365 survey): the viewed person's own marriages are always solid, with or without children; a line from one parent's card means that parent's alone; dashes mark only what isn't the viewed person's birth family: a step-child's line and everything on it below (the step-child's own marriages and their descendants' lines, `onStepLine` in the column engine; their cards are faded too, `FlowNodeData.stepLine`), a partner's other marriage (#350) and its children, and a one-parent line on a shared bus. A step-child's own card (`TreeNode.step`, not the cards further down its line nor a partner's other spouse) also carries the word "Step" (`StepTag`, `.tree-step-tag`: the photo's top-left corner on portrait cards, the top edge on bars), so the link kind never rests on the dash pattern alone.

## Add a relative from a card (#336)

A card's menu (#257) *Add a relative › Parent / Partner / Child / Brother or sister* opens `RelativeFinder` (`app/tree/RelativeFinder.tsx`) at the card, the same `PersonFinder` the empty parent slots use (#305), with a role switch and, for a child or a sibling of several families, a Family choice above the search (`PersonFinder`'s `header`). `relativeChoices.ts` holds the pure part: a child's choices are each marriage plus "No other parent" (the person's partnerless family, else a new one), starting on the latest marriage; a sibling picks a parent family; a parent fills a free slot as `gapParentPlan` does; a partner makes a new family. Picking someone runs the link plan (`runLinkPlan`); "Create … as a new person" opens the Add person dialog (the sheet on a phone) through its `relative` prop, with the typed words as the name, the relationship as a fixed line instead of the family finders, and sex blank. Its Save creates the person through `usePersonForm`'s `onCreated`, which replaces opening their page, then links them. Either way the tree reloads in place and the toast's Undo takes back the person and the links. On a phone the finder sits inline in a bottom sheet (`inline`).

## How two people are related (#256)

Desktop only. Shift-click a card (the person open in the panel is person 1, so one Shift-click is enough; Shift-clicking person 2 again takes them off; a third person replaces person 2), or press the panel's route icon button (`SidebarContent` `onRelate`) and click someone. `app/tree/useTreeRelate.ts` holds the pair and asks `client.relationship.get` (the Relationship tool's walk); `lib/tree/relate.ts` holds the click rules and `relateRoles`, which marks cards `first` / `second` / `on` / `dim` (`data.relate`) and lines `on` (copper, 3px) or `dim`. A line counts as on the path when the people its two cards stand for are consecutive on the path; a partner card stands for the couple. Decoration only: it never re-runs the layout. `TreeRelateCard` at the canvas foot says the relationship, the steps, the path's people and the shared ancestor; when the path runs through someone not drawn it names them and offers a Descendants view from the shared ancestor (`wholePathRoot`). Esc, the card's ×, a plain click or the empty tree clears it. The Relationship tool's "Show in the tree" opens `/tree?rootId=<shared ancestor>&mode=descendants&relate=<p1>,<p2>`.

## Multi-Spouse Rendering

- **BranchEdge**: drawn for each child; color = `_branchColor`; in colorblind mode a shape marker is drawn near each end cycling square→circle→triangle→diamond (from a marriage join, the source marker sits just past the parents' row edge). From a join the stalk is sized from the row edge, not the join, so at Tight spacing the child's drop no longer pokes up past the bus
- **Numbered marriages** (#368, ADR 0058): a person with two or more own partners (not a partner's faded other spouse) gets `FlowNodeData.marriageRings` on their card and each partner card `marriageBadge` (`MarriageMark`: `n` in marriage order, the lane's colour and offset), set in the column engine where the spouse cards are emitted. `MarriageMarks.tsx` draws a numbered ring on the person's right edge (bottom on bars) at each later lane, and the same number on the partner's left edge (top on bars) where its line arrives, so a later line running behind an earlier partner's card can't read as that partner's marriage. Every partner card (one partner or several) carries `coupleOf`, the name of who they married, and its hover tip names the couple and the marriage year (`Spouse.marriageYear`), above the card, or below it on bars, where the partner it married sits above. Those spouse lines carry `data.couple`; hovering a numbered partner card, or opening one in the panel, thickens that couple's line, fades the person's other marriages, their other partner cards (`.tree-node--under`) and the person's rings for those marriages (`data.activeMark`). The couple's line is raised over the faded cards (edge `zIndex: 1`), so it stays at full strength where it runs behind them, while the couple's own two cards are raised above it (`zIndex: 2`), so it still runs under their numbers (`shownEdges` / `shownNodes` in `TreeVisualization`, decoration only, off while the relationship shortcut is showing or exporting). The partner beside the person gets one mark, centred in the gap between the two cards (`MarriageMark.gap`, carried on the partner card), instead of a ring and a badge that touched at Tight spacing and on bars. In colourblind mode (`data.colorblindMode`) each mark takes its lane's branch shape instead of a circle. Below the cards' 0.6 zoom breakpoint the marks grow from 16px to 20px (`.tree-canvas[data-zoomed-out]`).
- **SpouseEdge**: horizontal connector, always solid for a person's own partners (a childless couple too); only a partner's faded other spouse (#350) gets a dashed one; each additional spouse offset vertically by `SPOUSE_LANE_STEP = 24px` so lanes, and the numbered marks on them, stay clear of each other (no gradient: a faded middle read badly over long spouse gaps). A person with two or more partners has one branch colour per lane, childless marriages included (ADR 0059); every other spouse connector is the plain `--color-tree-edge` (#1180)

---

## Display Preferences (localStorage)

| Key | Effect |
|-----|--------|
| `treeColorblindMode` | Shape markers on branch edges |
| `treeShowAgeIndicator` | "Show ages" in the Display controls (the desktop Display menu and the Display sheet below lg, #271): the age beside each card's status mark |
| `tree:orientation` | The Layout: `vertical` (Vertical picture), `compact` (Vertical compact, #379) or `horizontal` (bar cards); every view. Unlike the others, this is a **layout input**, not a post-layout decoration. |
| `treeArrangement` | "Arrangement" in the Display controls (#250): `even`; absent = Compact (d3's tidy packing, today). A **layout input** for descendants and ancestors (focus keeps its own; the control is disabled there). Even replaces `tree()(root)` with `lib/tree/layout/evenArrangement.ts`: descendants get **bands** (`placeBands`: each subtree its own column band, parent centred over its children, two leaves a sibling gap apart and any other pair a cousin gap, so nothing is tucked into a neighbour's space; about a quarter wider), ancestors get **pedigree slots** (`placePedigree`: generation g has 2^g fixed slots at a pitch of card + sibling gap at the deepest generation; father's line first, by sex, then the record's partner order; a known, non-repeat person's unknown parent inside the chart's depth gets an empty `pedigreeGap` / `pedigreeGapBar` node, a dashed box with no lines and nothing to click, id `gap-<childId>-<0 father\|1 mother>`). A person shown with more than two parents can't sit in fixed slots, so that tree keeps Compact. |
| `treeShowGaps` | "Show empty parent slots" in the Display controls, shown in Ancestors only (no other view draws slots or stubs) and only to people who can add a parent (contribute and up; a viewer gets neither the switch nor the slots): `false` hides the Even ancestors chart's `pedigreeGap` / `pedigreeGapBar` slots and their dotted lines (`data.missing`), and the Compact chart's parent stubs; absent = shown. The slot's dashed outline is `--color-tree-edge`, the same as its dotted line. Post-layout decoration in `TreeVisualization`: the slots keep their space. The old `treePartners` key (One couple card, #248, dropped after 1.3.1-rc.2) is removed on load. |
| `treeMutePartners` | "Fade partners" in the Display controls (Descendants only): `true` fades every partner card (`className: 'tree-node--muted'` on the node, back to full on hover) so the bloodline reads alone; absent = off. Post-layout decoration in `TreeVisualization`. |
| `treeStepChildren` | "Show step-children" in the Display controls (descendants and focus): `true` draws a person's own stepchildren (child links marked Step, and a spouse's other children who pass the timing guard, #366), faded on dashed lines with their whole line below; absent = hidden. A **layout input**: off, `withoutStepChildren` prunes them in `getLayoutMode`. |
| `treeSpacing` | "Spacing" in the Display controls (#249): `tight` or `roomy`; absent = Normal (today's gaps). A **layout input**: `layoutGeometry({ horizontal, secondName, spacing })` in `lib/tree/geometry.ts` builds the engine geometry. Horizontal gaps (generation pitch / siblings / cousins / partners): Tight 224 / 20 / 52 / 8, Normal 260 / 34 / 84 / 12, Roomy 300 / 50 / 120 / 18; vertical takes the same steps from its own constants (gaps between rows 38 / 76 / 118, siblings 35 / 60 / 88, cousins 87 / 140 / 200, partners 13 / 20 / 30). Focus view uses it too, including its side-tree overlap gap. |
| `treeUnderName` | "Under the name" in the Display controls (#12): `occupation`, `residence` (last residence) or `birthplace` replaces the dates line on portrait and bar cards; absent = Dates (today's cards). Post-layout decoration only. |
| `treeSecondName` | "Second name" in the Display controls: a NameVariant type (`Nickname`, `Maiden`, `Married`, `Anglicized`, `Alias`, `Given`) shown as a 12px second line under the portrait card's name; absent = None (today's cards). Vertical cards only (picture and compact, focus included); the dropdown is disabled in horizontal. On the compact card the line is 14px. Also a **layout input**: on, every portrait card is 168px (`personCardHeight(true)`) and generations are 244px apart (`SECOND_NAME_LAYOUT_GEOMETRY`), so the gap between rows is unchanged. |
| `treeChart` | The Chart menu before the direction switch at lg, and the Chart switch at the top of the Display sheet below lg (#376): `fan` draws the fan chart, `hourglass` the hourglass (#409), `pedigree` the pedigree chart (#410); absent = Tree. While it is on, `useTreeData({ lockMode: 'ancestors' })` pins every load to Ancestors and Descendants and Focus are disabled with "The fan chart shows ancestors only". |
| `treeHourglassUp` / `treeHourglassDown` | The hourglass's two Generations sliders (#409): up 2 to 7 (absent = 4), down 1 to 4 (absent = 2, or 1 on a phone). |
| `treePedigreeGenerations` / `treePedigreeBoxes` / `treePedigreeNumbers` | The pedigree's Display settings (#410): 3 to 7 generations (absent = 4, or 3 on a phone); `years` for Years only (absent = dates and places); `false` hides the ahnentafel numbers. |
| `treeFanShape` / `treeFanSweep` / `treeFanGenerations` / `treeFanColour` / `treeFanYears` | The fan chart's Display settings, the only ones shown while it is on: `full` (absent = half circle); the half circle's angle, 180 to 270 (absent = 180); 3 to 7 generations counting the centre person (absent = 5, or 4 on a phone); `plain`, `country`, `sourcing`, `photos`, `notes` or `research` (absent = Family lines, a tint per grandparent line; #394); `false` hides the years (absent = shown). Empty slots follow `treeShowGaps`. |


Node names use each person's **primary name** (the `NameVariant` marked
`IsPrimary`, else `FirstName`), resolved server-side in `GET /api/tree` via
`EffectiveFirstName` and rendered through `displayFullName` (`lib/utils/names.ts`).
The shared `personCardModel` only abbreviates long middle names; the older
quoted-nickname preference (`treeQuotedNames`) was removed.

The second line's names come from `TreeData.cardNames` (built in `lib/services/tree.ts`
from every NameVariant in the tree): per person, the name for each type (the preferred
one, else the first recorded, skipping one that is already the main line's first name),
plus `original` ("First Last" without the merged nickname) when the preferred name is a
nickname. With Nickname chosen, `TreeVisualization` passes `original` as the card's
`mainName`, so the nickname appears once, on its own line. A person with no name of the
chosen type keeps an empty line so a row stays level. The portrait card's dates sit on
its bottom edge (`.tree-card-dates`, margin-top auto) whether the name takes one line or two.

The line under the name reads `TreeData.cardFacts` (`getTreeCardFacts` in
`lib/db/queries/tree-card-facts.ts`, shaped by `buildCardFacts` in `lib/services/tree.ts`):
per person, the value of the latest OCCU event, the place of the latest RESI event that
has one, and the birth place, both places cut to the town (`townOf`, the part before the
first comma). "Latest" is by `SortableYear`, then the newest record. `TreeVisualization`
stamps `underName` and `underText` on each card; the card shows the text in the dates'
place in the normal font (`.tree-card-under`), or a blank line when the person has none,
so the card keeps its size and one row never mixes two kinds of fact (no fallback to dates).

The debug-only `treeRoundedPhotos` and `treeGreyscaleMode` prefs were removed (#271);
`useTreeDisplayPrefs` clears their stale keys.

---

## Card anatomy: status mark and age (#736)

Option B7, "split on a fade". Both cards render `StatusMark` with `size="tree"`: one
14px size in every state, ages on or off, status symbols on or off (14px is the
smallest size where `†` stays legible, so the Accessibility option adds the glyph
without growing the mark). Living is a plain dot; with symbols on, deceased carries
`†` and unknown `?`. Status comes from the payload's `isDeceased` via
`personCardModel` (`true` deceased, `false` living, anything else unknown), and the
mark is labelled with the `common.living` / `deceased` / `unknown` word.

- **Portrait card (`PersonNode`)**: the mark sits bottom-right inside the 72px photo
  area (`.status-tree`: 6px in from the right and up from the seam, so its centre is
  13px above the photo/name divider and its 2px card-colour ring clears it). With
  ages on, a 24px fade rises from the photo's foot (transparent to
  `rgba(28,25,23,.7)`) and the age sits at the left in white 11px bold tabular
  figures, level with the mark. Ages off: no fade, just the mark.
- **Bar card (`PersonBarNode`)**: the mark at the right end, with the age (12px bold,
  secondary text) just before it when ages are on.
- No age for an unknown status at 70+, so only the mark shows.
- The mark shows at every zoom; below the zoom threshold it reads as a coloured dot.
- Export JPEG renders the canvas, so the mark is included.

---

## Default root (#1055)

`GET /api/tree` uses the requested `id` when that person is in the tree. Otherwise
(no saved root after a first import, or a remembered `selectedRootPerson` from
another tree) `pickDefaultRoot` (`lib/tree/defaultRoot.ts`) opens at the ancestor
(no recorded parents) with the most generations of descendants; a tie goes to the
first in the file (lowest id). There is no home person setting: each device keeps
remembering where the tree last opened.

---

## Sidebar Flow

1. Click `PersonNode` → `onPersonClick(id)` → `setSelectedPersonId(id)` in page.tsx
2. `PersonSidebar` mounts and fetches `GET /api/people/:id`. The panel slides in from the **right** edge (`right-0`, `translate-x-full` → `translate-x-0`); close button sits top-left.
3. User edits fields; `isDirty` tracks unsaved changes. `SidebarContent` covers
   first/last name, **gender** (F / M / X non-binary / unknown toggle group, the
   same four buckets as the person form), birth date + place,
   living status, death date + place when deceased, and notes.
4. Save → `PUT /api/people/:id` → `onDataChanged()` → **silent reload** (viewport preserved, `fitViewVersion` not incremented)
5. "Focus Person" → `setSelectedRootId(id)` re-roots the whole tree
6. Read-only when `activePermission === 'view'`
7. **Double-click** a `PersonNode` → `onPersonDoubleClick(id)` → `handleFocusPerson(id)` — re-roots the tree on that person directly, the same as the sidebar's "Focus Person" action (shortcut that skips opening the sidebar). The callback threads through `TreeVisualization` into each node's `FlowNodeData.onPersonDoubleClick`.

The loading overlay is debounced: it only appears after 300ms of loading to avoid a flicker on fast responses.

---

## Load pipeline & instant-revisit cache

`loadTree` (page.tsx) is the single entry point for fetching tree data. Behaviour:

- **The URL holds the view.** `/tree?rootId=&mode=&chart=`: a re-root, a direction switch and a chart switch (`changeChart` in page.tsx) each push one history entry through `navigateTree`, so Back returns to the person, direction and chart before. The URL's chart wins over the saved one and is set before the load, so the load is pinned right (a chart but the card tree loads ancestors). `navigateTree` pushes a null state: Next's patched `pushState` passes a state already carrying its `__NA` mark straight through without moving its own URL, which left `useSearchParams` one entry behind and made the first Back do nothing. Switching from a chart to the card tree keeps Ancestors only for a person with parents (`keepModeFor`), so the start of a line never opens on an empty ancestors view.

- **Chrome-first loading boundary.** `TreeHeader` (the navy `TreeControlBar` at lg and up) renders on the
  first frame, whatever the fetch is doing; only the canvas region inside the
  container waits. That interior renders one of four states — error message,
  "no tree" card (`phase === 'ready'` with no data), a full-bleed `skeleton`
  block while loading, or `TreeVisualization`. The page no longer early-returns a
  full-page loading/error/empty screen (Review 6, tranche 6), so switching root or
  direction never blanks the controls you just used. `PersonSidebar` mounts only
  once `treeData` exists. Both chrome components take a `ready` prop (`treeData
  !== null`): before data lands the direction buttons, search field and export are
  **disabled** rather than clickable-but-inert (`handleModeChange` needs a root),
  and a disabled direction gives no reason yet — it cannot know whether a
  direction is unavailable.
- **Desktop chrome (#71, lg and up).** One ink navy control bar replaces the white
  header and the left rail: Find (`/` focuses it; picking someone re-roots), Export
  JPEG as an icon, the root person (photo and name, no label) with **Bring into
  view**, then the Descendants / Ancestors / Focus switch and the Display menu
  (Layout, Depth, Show ages). Bring into view only moves the viewport (`setCenter`
  on the root's node at no less than `READABLE_ZOOM`); it never refetches or lays
  the tree out again. The bar's popovers (Find's list, Display) are portalled to
  `<body>` so they stay white page popovers rather than inherit the island's
  tokens. Below lg the white header and the Display sheet stay as they were.
- **Desktop person panel (#71, lg and up).** `PersonSidebar` passes `panel` to
  `SidebarContent`: a navy head (photo, serif name, years; close at top right),
  Open person page and Focus here, the person's preferred note (from #555; serif,
  clamped by `LeadText`, read with one `notes.listForOwner` call only while the
  Notes row is shut), then the quick edit two fields to a row with Sex as a select
  and Living status under it, the Notes row (no count) and a pinned Discard / Save.
  The panel is 340px from lg (`--tree-sidebar-w`). Below lg and on the phone the
  old layout renders unchanged.
- **Flash-free "no tree" state.** `useLoadPhase(loading)`
  (`app/components/useLoadPhase.ts`) gates the empty-state card so a fast load can
  never flash "no tree" before data lands; the skeleton covers `pending` and
  `loading` alike.
- **Read-through cache (instant revisit).** Each successful fetch is stored in the
  shared module-level `dataCache` (`lib/data/cache.ts`) under
  `tree:owner=${ownerId}:root=${rootId}:mode=${mode}`. When a load is requested with
  both root **and** an explicit mode known up front, a cache hit paints the tree
  synchronously (no loading screen) and revalidates in the background
  (stale-while-revalidate). The suggested-mode branch can't use the cache key (its
  key is only known from the response). Silent reloads (sidebar saves) always fetch
  fresh. Writes anywhere clear `dataCache` via the `withCacheInvalidation` decorator
  on `getDataClient()`, so edits invalidate the cached tree.
- **Mode persistence.** Alongside `selectedRootPerson`, the resolved mode is saved to
  `selectedRootMode` in localStorage. A bare `/tree` visit (e.g. the navbar link)
  restores both and passes the mode explicitly — reaching the cache and skipping the
  suggested-mode double-fetch, while rendering the identical resolved view.

---

## TreeVisualization rendering details

### Zoom buttons
Zoom in, zoom out and Fit are `ZoomButtons` (`app/components/ZoomButtons.tsx`) on every chart and on the full maps: the card tree's `TreeZoomControls` drives React Flow (`zoomIn`, `zoomOut`, `fitView`), the fan, hourglass and pedigree their own viewport. One look, bottom left on the tree, every chart and the full maps (on Explore they move out beside the open place card), md and up on the charts, marked `data-fan-controls` so no export draws them. On the card tree they are a bottom-left React Flow panel, clear of the minimap and the credit line on the right. The minimap and the zoom percentage are the card tree's only.

### ZoomIndicator
A `Panel` component rendered top-right inside the React Flow canvas. Reads `transform[2]` from the React Flow store via `useStore` and displays the current zoom as a percentage with a brief scale-pop animation (`zoom-tick` keyframe in `globals.css`) each time the value changes.

### fitViewWithAnchor
Replaces the default `fitView` on initial load and on explicit reloads (`fitViewVersion` increments). Logic:

1. Use `bounds` from the layout's `LayoutOutput` (the renderer does not recompute bounding boxes) to derive the "natural" zoom that would fit the whole tree.
2. If `naturalZoom >= READABLE_ZOOM` (0.7): fall back to regular `fitView` (the whole tree fits with readable names).
3. Otherwise: open at `READABLE_ZOOM` and set the viewport per the layout-declared `anchor: { nodeId, placement }`. The minimap and the zoom buttons' Fit still show the whole tree (FL-1, 2026-09-23 UX sweep):
   - **Descendants** declares the root card with `placement: 'top'` (60 px padding).
   - **Ancestors** declares the root person's card with `placement: 'bottom'` (Y is inverted, so it sits on the bottom row).
   - **Focus** declares the focus card with `placement: 'center'` (`person-<id>` post-dedup; `center-person-<id>` in Stage A).
   The renderer never re-derives per-mode anchor policy — each layout knows its own anchor.
4. Container dimensions are read from a `containerDivRef` DOM ref at call time (not from the React Flow store) to avoid stale-closure races.

### Post-layout decoration
Layout output is pure geometry + identity. Interaction state — `isSidebarSelected`, `onPersonClick`/`onPersonDoubleClick`, and the display preferences — is injected into node `data` by an effect in `TreeVisualization` AFTER layout. Clicking a card (opening the sidebar) therefore re-runs only that decoration map, never d3 layout.

### Canvas hide/show (isPositioned)
The container div starts at `opacity: 0`. After `fitViewWithAnchor` runs and one `requestAnimationFrame` tick has passed, `isPositioned` is set to `true` and the canvas fades in (`opacity 0.15s ease`). On subsequent silent reloads (sidebar saves), `fitViewVersion` is not incremented so the canvas stays visible. On explicit reloads (mode change, new root), the canvas is briefly hidden again while the new layout settles.

---

## JPEG Export (`useTreeExport.ts`)

1. Save current viewport
2. Calculate bounding box of all nodes
3. Expand container to fit tree + 100px padding
4. Set viewport to zoom=1 at bounding box origin
5. Wait 500ms for render to settle
6. `html-to-image toJpeg()` — excludes controls, minimap, attribution
7. Restore viewport with smooth animation
8. Download as `family_tree_<rootId>.jpg`

---

## D3 Usage

- Package: **`d3-hierarchy`** (npm), not full D3 via CDN
- Functions used: `hierarchy()`, `tree()`, `.nodeSize()`, `.separation()`
- React Flow handles all DOM rendering — D3 is only for position calculation

## React Flow

- Package: **`@xyflow/react`** 12 (React Flow 12; moved from `reactflow` 11 in #402). Its stylesheet is `@xyflow/react/dist/style.css`, imported by `TreeVisualization`.
- Node and edge props are typed by the whole node/edge: `NodeProps<FlowNode>`, `EdgeProps<FlowEdge>`. `FlowNodeData` and `BranchEdgeData` are type aliases, not interfaces, so they meet the library's `Record<string, unknown>` data constraint.
- `TreeFlowInstance` (`types.ts`) is the instance typed with our nodes and edges; `onReady`, the export hook and the page's "Bring into view" take it.
- A node's measured size is `node.measured`, and its absolute position is `getInternalNode(id).internals.positionAbsolute` (the repeat pill and "Bring into view" use both). The export bounds come from `instance.getNodesBounds(nodes)`.
- `nodeTypes` and `edgeTypes` are module constants: React Flow 12 warns when their identity changes.

---

## Focus Tree Debug Script (`scripts/debug/test-focus-tree.ts`)

Run against a live database to validate focus-mode layout for a specific person:

```bash
npx tsx --env-file=.env.local scripts/debug/test-focus-tree.ts [personId]
```

What it prints:
1. **Tree structures** — left (paternal), right (maternal), center (focus + descendants) with spouses and `otherParentId` annotations
2. **Center tree edge routing** — for each child node, which source node its edge comes from (main node vs. which spouse), and flags genuine mismatches where `otherParentId` is not found in the parent's spouse list
3. **Tree statistics** — depth and node count per subtree
4. **Trimming analysis** — how many nodes are removed from the right tree to eliminate left-tree duplicates
5. **Layout output** — Pass 1/2 columns computed by the REAL `computeColumnLayout`, a Pass 3 per-y-level overlap report, per-y-level node position tables, gap checks between all three trees, and the final composed `computeFocusLayout` node/edge counts + focus position

## Layout regression tests

- `__tests__/unit/tree-edge-invariants.pglite.test.ts` — six unusual family shapes (two brothers marry the same woman, first cousins marry, multi-spouse with a childless marriage, half-siblings, a child in two families, uncle marries niece) run through the real tree service and every layout mode; asserts unique node and edge ids, edges that end on real cards, no overlaps, spouses on one row, and that a person reached again is one repeat card pointing at a full card (#13).
- `__tests__/unit/tree-layout-parity.test.ts` — golden snapshots of `useTreeLayoutMode` output (nodes, positions, edges, colors, handles) on fixture trees covering multi-spouse colors, birth-year sorting, the matrilineal edge-source rule, ancestor inversion + sibling injection, and Stage A/D focus composition — plus assertions on the declared `anchor`/`bounds` and the unknown-mode fallback. **Any intentional layout change must update these snapshots deliberately** (`vitest -u`) — an unexpected diff means behavior drifted.
- `__tests__/unit/focus-tree-layout.test.ts` — geometry invariants driven through the real exported `columnSeparation()` / `mirrorLeftEdge()` (not replicas), plus Pass 3b LEFT↔RIGHT separation regression tests against `computeFocusLayout`.
- `__tests__/unit/tree-node-keys.test.ts` — NodeKey codec round-trips and the historical canonical-ID semantics.

---

## Debug Tools

### `DebugOverlay` (`app/components/tree/DebugOverlay.tsx`)

Dev-only SVG overlay that renders positioning diagnostics on the tree canvas. **Only active when `NODE_ENV=development`.**

**Toggle:** Press `D` on the tree page (no-op inside text inputs).

**What it renders (per node):**
- Green bounding box (104×152px card footprint)
- Red center dot (React Flow edge anchor point)
- Cyan label above card: `#<personId>  (<cx>, <cy>)` in canvas coordinates
- Yellow `[S1]`/`[S2]` badge at bottom of spouse cards

**Between adjacent nodes on the same Y level:**
- Orange bracket + pixel gap label: `64px`
- Red bracket + negative value on overlap: `-8px`

**Per edge:**
- Dark pill label at edge midpoint: `42→67` (or `42s0` for spouse nodes)

All labels stay constant pixel size across zoom levels (values divided by zoom). Useful for describing node-overlap and wrong-edge problems to Claude with exact numbers.

---

## Related API Endpoints

| Endpoint | Method | Used by |
|----------|--------|---------|
| `/api/tree` | GET | Main tree page |
| `/api/people/:id` | GET, PUT | PersonSidebar |
| `/api/media?personId=` | GET | PersonSidebar (photo) |
| `/api/relationship?person1=&person2=` | GET | `app/relationship/page.tsx` (Relationship Calculator) |
