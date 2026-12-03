/**
 * Layout-mode registry: one entry per display mode, each a pure function from
 * tree data to a LayoutOutput. The renderer dispatches through this table and
 * carries NO per-mode branching, so adding a layout mode (horizontal, fan
 * chart, …) means adding one entry here + its compute module under
 * lib/tree/layout/ — no changes to TreeVisualization.
 *
 * A new mode also needs the server to offer it (`suggestedMode` in
 * lib/services/tree.ts) and the mode pickers in app/tree/TreeHeader.tsx /
 * TreeLeftRail.tsx to list it — both are data/UI concerns, not layout ones.
 */
import type { TreeNode, FocusTrees, LayoutOutput } from '@/app/components/tree/types';
import type { TreeSpacing, TreeArrangement, TreeOrientation } from '@/lib/tree/geometry';
import { computeStandardLayout } from './standardLayout';
import { computeFocusLayout } from './focusLayout';
import { markTwinCards } from './twinCards';
import { snapParentDrops } from './snapDrops';
import { withStepFamilies, withoutStepChildren } from './stepFamilies';

export interface TreeLayoutInput {
  /** Single-hierarchy input (descendants / ancestors). */
  tree?: TreeNode | null;
  /** Three-subtree input (focus mode). */
  focusTrees?: FocusTrees | null;
  /** The Display menu's Layout, in every view (focus too since #337): the
   *  Vertical picture or Vertical compact card (#379), or horizontal bars. */
  orientation?: TreeOrientation;
  /** Vertical cards carry the Display menu's second name line (taller cards,
   *  generations further apart). Picture and compact cards; bars ignore it. */
  secondName?: boolean;
  /** The Display menu's Spacing (#249); Normal (today's gaps) when left out. */
  spacing?: TreeSpacing;
  /** The Display menu's Arrangement (#250); focus view has none of its own. */
  arrangement?: TreeArrangement;
  /** The Display menu's faded step-family (#350): descendants only. */
  stepFamilies?: boolean;
  /** Display › "Show step-children": false drops the person's own stepchildren
   *  (descendants and focus). Absent = shown. */
  stepChildren?: boolean;
}

export interface TreeLayoutMode {
  id: string;
  compute(input: TreeLayoutInput): LayoutOutput;
}

const MODES: Record<string, TreeLayoutMode> = {
  descendants: {
    id: 'descendants',
    compute: ({ tree, orientation, secondName, spacing, arrangement, stepFamilies, stepChildren = true }) => {
      const own = tree && !stepChildren ? withoutStepChildren(tree) : tree ?? null;
      return computeStandardLayout(own && stepFamilies ? withStepFamilies(own) : own, 'descendants', orientation, secondName, spacing, arrangement);
    },
  },
  ancestors: {
    id: 'ancestors',
    compute: ({ tree, orientation, secondName, spacing, arrangement }) => computeStandardLayout(tree ?? null, 'ancestors', orientation, secondName, spacing, arrangement),
  },
  focus: {
    id: 'focus',
    // Focus follows `orientation` too (#337). Focus without focusTrees (shouldn't
    // happen — the API populates them for mode=focus) falls back to a
    // descendants layout of whatever tree we have.
    compute: ({ tree, focusTrees, orientation, secondName, spacing, stepChildren = true }) =>
      focusTrees ? computeFocusLayout(stepChildren ? focusTrees : focusWithoutStepChildren(focusTrees), secondName, spacing, orientation)
        : computeStandardLayout(tree && !stepChildren ? withoutStepChildren(tree) : tree ?? null, 'descendants', orientation, secondName, spacing),
  },
};

function focusWithoutStepChildren(f: FocusTrees): FocusTrees {
  const prune = (t: TreeNode | null) => (t ? withoutStepChildren(t) : t);
  return f.stage === 'D'
    ? { ...f, center: withoutStepChildren(f.center), left: prune(f.left), right: prune(f.right) }
    : { ...f, center: withoutStepChildren(f.center) };
}

/** Resolve a layout mode; unknown IDs fall back to descendants. Every mode's
 *  output gets the near-child drop snap (#15) and the same-person link badges (#13). */
export function getLayoutMode(id: string): TreeLayoutMode {
  const mode = MODES[id] ?? MODES.descendants;
  return { id: mode.id, compute: (input) => markTwinCards(snapParentDrops(mode.compute(input))) };
}
