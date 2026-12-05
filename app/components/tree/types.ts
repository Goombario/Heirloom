// TypeScript interfaces for Tree2 visualization

import type { Node as ReactFlowNode, Edge as ReactFlowEdge, ReactFlowInstance } from '@xyflow/react';

/**
 * Tree node structure from API endpoint
 * Represents a person and their relationships in the family tree
 */
/**
 * A card's life span as display years, formatted server-side ("~1876" keeps its
 * "~"), for `<Lifespan preformatted>` (#808, DV-1). `deceased` without a death
 * year reads "1895–?". A living person's card reads "b. 1954": "1954–living"
 * doesn't fit the card's date strip.
 */
export interface TreeLifespan {
  birth: string | null;
  death: string | null;
  deceased: boolean;
}

export interface TreeNode {
  id: number;
  name: string;
  photoMediaId: number | null;
  focalX?: number;
  focalY?: number;
  focalRadius?: number | null;
  sex?: string | null;
  lifespan?: TreeLifespan;
  age?: number | string; // computed server-side; string (e.g. "6mo") for infants, number for older
  /** Birth year (parsed) — used to sort siblings/children left-to-right by birth order */
  birthYear?: number;
  spouses: Spouse[];
  isDeceased?: boolean | null;
  otherParentId?: number;
  children?: TreeNode[];
  /** Populated only for the root in ancestor mode — siblings to display at the same generation */
  siblings?: SiblingInfo[];
  /** The person was already reached elsewhere in this tree (pedigree collapse):
   *  a stub with no spouses or relatives, drawn as a faded repeat card (#13). */
  repeat?: true;
  /** A stepchild of the person above: recorded as Step to them, or a partner's
   *  child from another family (#366, ADR 0058). Drawn faded (#350). */
  step?: true;
  /** Ancestors mode, on a parent: the person below's link to them when it isn't
   *  by birth (#376). */
  parentLink?: 'Adoption' | 'Foster' | 'Step' | 'Guardian';
  /** Descendants mode, on a child: their link to the person above when it is
   *  neither by birth nor Step (#409). The hourglass keeps an adopted child,
   *  marked in words, and leaves foster and guardian links out. */
  childLink?: 'Adoption' | 'Foster' | 'Guardian';
  /** Ancestors mode, on a parent of someone with two or more parent families:
   *  which of that person's parent families (record order) it came from (#376). */
  parentFamily?: number;
}

/**
 * Sibling information attached to the root person in ancestor mode
 */
interface SiblingInfo {
  id: number;
  name: string;
  photoMediaId: number | null;
  focalX?: number;
  focalY?: number;
  focalRadius?: number | null;
  sex?: string | null;
  lifespan?: TreeLifespan;
  age?: number | string;
  /** Birth year (parsed) — used to sort siblings left-to-right by birth order */
  birthYear?: number;
  isDeceased?: boolean | null;
  /** ID of the parent node (already in the tree) to draw the edge from */
  connectingParentId: number;
}

/**
 * Spouse information attached to a person
 */
export interface Spouse {
  id: number;
  name: string;
  photoMediaId: number | null;
  focalX?: number;
  focalY?: number;
  focalRadius?: number | null;
  sex?: string | null;
  lifespan?: TreeLifespan;
  age?: number | string; // computed server-side; string (e.g. "6mo") for infants, number for older
  /** Birth year (parsed) — used to sort multiple spouses left-to-right by birth order */
  birthYear?: number;
  isDeceased?: boolean | null;
  hasChildren: boolean;
  /** This partner had another marriage that isn't drawn on this chart (#349):
   *  the card shows a stack behind it that re-roots the tree on them. */
  otherMarriage?: true;
  /** Those other marriages with a known partner (#350): the partner and their
   *  children, one level deep, drawn faded when the Display option is on. */
  otherFamilies?: { partner: Spouse; children: TreeNode[] }[];
  /** A partner's other spouse drawn faded beside them (#350): whose partner. */
  stepOf?: number;
  /** The year of this marriage, when known: the couple's hover tip (#368). */
  marriageYear?: number;
}

/** One numbered marriage of a person with two or more partners (#368): `n` in
 *  marriage order, the lane's colour, and the lane's offset from the card's middle
 *  (across the line, as SpouseEdge draws it). */
/** `childless`: no child of this marriage is shown, so Fade partners fades the mark with the partner. */
interface MarriageMark { n: number; color: string; lane: number; gap?: number; childless?: boolean }

/**
 * Tagged union for Focus view mode. Stage A is fallback (focus has no parents),
 * Stage D is the canonical case (focus has at least one parent).
 */
export type FocusTrees =
  | {
      /** No parents → CENTER rooted at the focus person; no left/right ancestor chains. */
      stage: 'A';
      center: TreeNode;
      focusPersonId: number;
    }
  | {
      /** At least one parent → CENTER rooted at the father (or mother if no father). */
      stage: 'D';
      /** Paternal ancestor chain terminating at the father (leaf, deduped into CENTER). */
      left: TreeNode | null;
      /** Maternal ancestor chain terminating at the mother (leaf, deduped into CENTER). */
      right: TreeNode | null;
      center: TreeNode;
      focusPersonId: number;
      /** ID of the focus person's immediate father (left-tree side); null when only the mother exists. */
      leftParentId: number | null;
      /** ID of the focus person's immediate mother (right-tree side); null when only the father exists. */
      rightParentId: number | null;
    };

/** A person as the chart-edge stub names them (#367). */
export interface ChartEdgePerson { id: number; name: string; given: string }
/** One of the start person's parent families (#367). `kind` is the start
 *  person's link to it: a family with any non-birth link is named by that link. */
export interface ChartEdgeParentFamily {
  kind: 'Birth' | 'Adoption' | 'Foster' | 'Step' | 'Guardian' | 'Unknown';
  rootOn: number;
  parents: ChartEdgePerson[];
}
/** One of the start person's children (#367), with the other parent. */
export interface ChartEdgeChild extends ChartEdgePerson { birthYear?: number; otherParent?: ChartEdgePerson }

/**
 * Full tree data returned from API
 */
export interface TreeData {
  tree: TreeNode;
  roots: { id: number; name: string }[];
  currentRootId: number;
  currentMode: 'descendants' | 'ancestors' | 'focus';
  suggestedMode: 'descendants' | 'ancestors' | 'focus';
  parents: { id: number; name: string }[];
  /** The start person's parent families, birth first (#367): the Descendants
   *  chart's "up a generation" stub. `rootOn` is the family's first-listed
   *  partner, whom the chart re-roots on; the other partner shows beside them. */
  rootParentFamilies?: ChartEdgeParentFamily[];
  /** The start person's own children, oldest first (#367): the Ancestors
   *  chart's "down a generation" stub. */
  rootChildren?: ChartEdgeChild[];
  allPeople: {
    id: number;
    name: string;
    /** Space-joined name-variant names, for searching across all of a person's names. */
    allNames?: string | null;
    isRoot: boolean;
    isLeaf: boolean;
    hasAncestors: boolean;
    hasDescendants: boolean;
    isIsolated: boolean;
  }[];
  focusTrees?: FocusTrees;
  /**
   * Names for the cards' optional second line (the Display menu's "Second name"),
   * keyed by person id. Only people with something to show are listed.
   */
  cardNames?: Record<number, TreeCardNames>;
  /** Facts for the cards' line under the name (#12), keyed by person id. Only
   *  people with at least one are listed. */
  cardFacts?: Record<number, TreeCardFacts>;
}

/** What the Display menu's "Under the name" puts on the card's line under the name (#12). */
export const TREE_UNDER_NAME = ['dates', 'occupation', 'residence', 'birthplace'] as const;
export type TreeUnderName = typeof TREE_UNDER_NAME[number];

/** One person's facts for the line under the name. Places are the town only. */
export interface TreeCardFacts {
  occupation?: string;
  /** Town of the latest residence event. */
  residence?: string;
  /** Town of the birth place. */
  birthplace?: string;
}

/** The name types the Display menu's "Second name" can show (NameVariant types). */
export const TREE_SECOND_NAME_TYPES = ['Nickname', 'Maiden', 'Married', 'Anglicized', 'Alias', 'Given'] as const;
export type TreeSecondNameType = typeof TREE_SECOND_NAME_TYPES[number];

/** One person's names for the card's second line. */
export interface TreeCardNames {
  /** "First Last" without the merged nickname; set only when the preferred name is a nickname. */
  original?: string;
  /** The name to show for each type: the preferred one first, else the first recorded. */
  byType: Partial<Record<TreeSecondNameType, string>>;
}

/**
 * Custom data attached to React Flow nodes
 */
/** The chart-edge stub (#367): what lies past the start person's edge of the chart. */
export interface ChartEdgeStub {
  /** 'up' above the Descendants start person (their parents), 'down' below the
   *  Ancestors start person (their children). */
  direction: 'up' | 'down';
  /** Horizontal layout: the stub sits on the start card's left. */
  horizontal: boolean;
  rootName: string;
  parentFamilies: ChartEdgeParentFamily[];
  children: ChartEdgeChild[];
  /** Re-root on a person, keeping the view (the double-click path, #308). */
  onGo: (personId: number) => void;
}

export type FlowNodeData = {
  person: TreeNode | Spouse;
  /** A person with two or more partners (#368): a numbered ring where each of
   *  their spouse lines leaves the card. */
  marriageRings?: MarriageMark[];
  /** A partner card of such a person (#368): the same number where its line
   *  arrives, and who it married, for the hover tip. */
  marriageBadge?: MarriageMark & { ofName: string };  // `gap`: the partner beside the person, one mark centred in the gap
  /** Hovering a numbered partner card highlights that couple's line (#368). */
  onCoupleHover?: (couple: [number, number] | null) => void;
  /** Set only on the chart-edge stub node (#367). */
  edgeStub?: ChartEdgeStub;
  isSpouse?: boolean;
  spouseIndex?: number;
  parentPersonId?: number;
  /** A partner card: the name of who they married, for the couple's hover tip. */
  coupleOf?: string;
  /** A couple is hovered or open (#368): its marriage number; the person's
   *  other rings dim. */
  activeMark?: number;
  /** Display › Fade partners is on: a childless marriage's ring fades with its partner. */
  mutePartners?: boolean;
  /** Colourblind mode is on: marriage marks take their lane's branch shape. */
  colorblindMode?: boolean;
  /** A later card for a person drawn in full elsewhere in this layout: the id of
   *  that full card. The repeat is faded, has an "Also in this tree" pill that
   *  pans there, and opens no editor of its own (#13). */
  repeatOf?: string;
  /** The person's other full cards in this layout (a woman who married brothers
   *  in turn stands beside each, #13): a link badge pans to the first.
   *  `besideName` names the partner that card stands beside. */
  twins?: { nodeId: string; besideName?: string }[];
  /** On a step-child's line in the viewed person's chart: the step-child, their
   *  partners and descendants. Drawn faded like a step card (#350). */
  stepLine?: true;
  /** An empty slot in the Even ancestors chart (#250): an unknown parent, drawn
   *  as a faint dashed box; editors can click it to add that parent (#305).
   *  `person` is a blank stand-in. */
  placeholder?: true;
  /** A placeholder drawn as a missing-parent stub in Compact ancestors (#307):
   *  a dashed stub and ring above the card, not a card-sized slot. */
  stub?: true;
  /** An empty slot's child and side (0 = father's, 1 = mother's), for adding that parent (#305). */
  gapOf?: GapTarget;
  /** Set on empty slots when the viewer can edit: opens the add-a-parent finder at the slot. */
  onAddParent?: (gap: GapTarget, anchor: HTMLElement) => void;
  /** An unmarked join on a marriage line between separate cards (#304): the
   *  marriage's children's lines leave from its middle. Draws nothing. */
  marriageJoin?: true;
  /** A marriage join's two people: the person and that marriage's partner. */
  joinOf?: [number, number];
  /** "How are they related?" (#256): this card is person 1, person 2, on the path
   *  between them, or faded. */
  relate?: 'first' | 'second' | 'on' | 'dim';
  isSelected?: boolean; // True for the root/leaf person being viewed
  isSidebarSelected?: boolean; // True for the person clicked to open sidebar
  onPersonClick?: (id: number, opts?: { shift?: boolean }) => void;
  onPersonDoubleClick?: (id: number) => void;
  showAgeIndicator?: boolean;
  /** The living-status mark on the card (#68); hidden only when false. */
  showStatusMark?: boolean;
  /** The second name line is on (vertical cards): the card is taller, even when
   *  this person has no name of the chosen type. */
  secondNameOn?: boolean;
  /** The name for the card's second line, or null for an empty line. */
  secondName?: string | null;
  /** Replaces the main line (the original name when Nickname is the second name). */
  mainName?: string;
  /** The Display menu's "Under the name" (#12): set when it isn't dates. The card
   *  shows `underText` there in the normal font, or a blank line when it's null. */
  underName?: Exclude<TreeUnderName, 'dates'>;
  underText?: string | null;
  /** DEBUG (horizontal bar review): zoom level below which the bar switches to
   *  zoomed-out mode (name-only, scaled). Default 0.6. */
  barZoomThreshold?: number;
};

/**
 * React Flow node with our custom data
 */
export type FlowNode = ReactFlowNode<FlowNodeData>;

/**
 * Custom data for branch edges (parent-child connections where parent has multiple spouses)
 * and spouse connector edges (horizontal links between a person and their spouses).
 */
/** The child an empty pedigree slot belongs to, and which parent it stands for (#305). */
export interface GapTarget {
  childId: number;
  slot: 0 | 1;
  childName: string;
}

type BranchEdgeData = {
  shapeIndex?: number;
  colorblindMode?: boolean;
  spouseIndex?: number;   // which spouse this connector leads to (0-based)
  totalSpouses?: number;  // total number of spouses on the source node
  /** A spouse line of a person with two or more partners: [person, partner],
   *  for the hover and selection highlight (#368). */
  couple?: [number, number];
  /** Spouse-connector lane axis: 'x' = horizontal lanes (vertical layout,
   *  default), 'y' = vertical lanes (horizontal layout, spouses stacked). */
  laneAxis?: 'x' | 'y';
  /** Parent lines: the drop leaves the parent here (the bracket's axis) instead
   *  of the card's middle, onto a child just off it (#15). */
  snapTo?: number;
  /** A dotted line to an empty pedigree slot (#306): an unknown parent, not a person. */
  missing?: boolean;
  /** A child with one known parent beside a parent drawn with a partner (#309
   *  fix A): dashed, from the parent's own card, with no shape marker. */
  oneParent?: true;
  /** A line from a marriage join (#304): how far the join sits inside the parents'
   *  row, so the bus to the children runs below the cards, not through them. */
  joinDepth?: number;
};

/**
 * React Flow edge (connections between nodes)
 */
export type FlowEdge = ReactFlowEdge<BranchEdgeData>;

/** The tree canvas's React Flow instance, typed with our nodes and edges. */
export type TreeFlowInstance = ReactFlowInstance<FlowNode, FlowEdge>;

/**
 * Result from a single column-engine pass (nodes + edges only)
 */
export interface LayoutResult {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/**
 * Bounding box of a finished layout in canvas px (card extents included).
 */
export interface LayoutBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Viewport anchor declared by the layout: which node the initial fit should
 * center on horizontally, and where it belongs vertically. The renderer must
 * not re-derive this per mode — each layout knows its own anchor.
 * (Not exported: consumers receive it via LayoutOutput['anchor'].)
 */
interface LayoutAnchor {
  nodeId: string;
  placement: 'top' | 'bottom' | 'center' | 'left' | 'right';
}

/**
 * Full output of a mode layout (standard / focus): positioned nodes + edges
 * plus the geometry the renderer needs for viewport fitting. `bounds` and
 * `anchor` are null only for empty layouts.
 */
export interface LayoutOutput extends LayoutResult {
  bounds: LayoutBounds | null;
  anchor: LayoutAnchor | null;
}
