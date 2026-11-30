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
import type { TreeSpacing, TreeArrangement } from '@/lib/tree/geometry';
import { computeStandardLayout } from './standardLayout';
import { computeFocusLayout } from './focusLayout';
import { markTwinCards } from './twinCards';
import { snapParentDrops } from './snapDrops';
import { withStepFamilies } from './stepFamilies';

export interface TreeLayoutInput {
  /** Single-hierarchy input (descendants / ancestors). */
  tree?: TreeNode | null;
  /** Three-subtree input (focus mode). */
  focusTrees?: FocusTrees | null;
  /** Card orientation, in every view (focus too since #337). */
  orientation?: 'vertical' | 'horizontal';
  /** Portrait cards carry the Display menu's second name line (taller cards,
   *  generations further apart). Vertical cards only; bars ignore it. */
  secondName?: boolean;
  /** The Display menu's Spacing (#249); Normal (today's gaps) when left out. */
  spacing?: TreeSpacing;
  /** The Display menu's Arrangement (#250); focus view has none of its own. */
  arrangement?: TreeArrangement;
  /** The Display menu's faded step-family (#350): descendants only. */
  stepFamilies?: boolean;
}

export interface TreeLayoutMode {
  id: string;
  compute(input: TreeLayoutInput): LayoutOutput;
}

const MODES: Record<string, TreeLayoutMode> = {
  descendants: {
    id: 'descendants',
    compute: ({ tree, orientation, secondName, spacing, arrangement, stepFamilies }) =>
      computeStandardLayout(tree && stepFamilies ? withStepFamilies(tree) : tree ?? null, 'descendants', orientation, secondName, spacing, arrangement),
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
    compute: ({ tree, focusTrees, orientation, secondName, spacing }) =>
      focusTrees ? computeFocusLayout(focusTrees, secondName, spacing, orientation) : computeStandardLayout(tree ?? null, 'descendants', orientation, secondName, spacing),
  },
};

/** Resolve a layout mode; unknown IDs fall back to descendants. Every mode's
 *  output gets the near-child drop snap (#15) and the same-person link badges (#13). */
export function getLayoutMode(id: string): TreeLayoutMode {
  const mode = MODES[id] ?? MODES.descendants;
  return { id: mode.id, compute: (input) => markTwinCards(snapParentDrops(mode.compute(input))) };
}
