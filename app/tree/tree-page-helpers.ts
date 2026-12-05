import type { TreeLifespan } from '@/app/components/tree/types';

export type TreeMode = 'descendants' | 'ancestors' | 'focus';

export interface TreePersonInfo {
    id: number;
    name: string;
    allNames?: string | null;
    isRoot: boolean;
    isLeaf: boolean;
    hasAncestors: boolean;
    hasDescendants: boolean;
    isIsolated: boolean;
}

/**
 * Token-AND search over a person's name + name variants. Empty query matches all.
 * Mirrors the inline filter the tree search box used.
 */
export function filterTreePeople<T extends { name: string; allNames?: string | null }>(
    people: T[],
    query: string,
): T[] {
    const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return people.filter((p) => {
        const haystack = `${p.name} ${p.allNames ?? ''}`.toLowerCase();
        return tokens.length === 0 || tokens.every((token) => haystack.includes(token));
    });
}

/**
 * Best view mode for a target person: focus whenever they have ancestors — both
 * for the two-directional case and for a leaf (ancestors but no descendants),
 * whose focus view still renders usefully because the side clusters are rooted at
 * the grandparents. Only a person with no ancestors at all falls back to
 * descendants.
 */
export function bestModeFor(info: { hasAncestors?: boolean; hasDescendants?: boolean } | undefined): TreeMode {
    const canAnc = info?.hasAncestors ?? false;
    return canAnc ? 'focus' : 'descendants';
}

/**
 * The view for re-rooting on a person from the canvas (double-click, #308):
 * stay in the current view when the person can fill it, so browsing up an
 * ancestors chart stays an ancestors chart. Someone with no parents can't fill
 * ancestors, nor someone with no children descendants; they fall back to
 * {@link bestModeFor}. Focus already is the best view whenever it can draw.
 */
export function keepModeFor(current: TreeMode, info: { hasAncestors?: boolean; hasDescendants?: boolean } | undefined): TreeMode {
    if (current === 'ancestors' && info?.hasAncestors) return 'ancestors';
    if (current === 'descendants' && info?.hasDescendants) return 'descendants';
    return bestModeFor(info);
}

/** A drawn person's face: what the tree payload holds for a card, spouse or sibling. */
export interface DrawnPersonFace {
    id: number;
    name: string;
    lifespan?: TreeLifespan;
    photoMediaId: number | null;
    focalX?: number;
    focalY?: number;
    focalRadius?: number | null;
    sex?: string | null;
}

/**
 * Finds a person anywhere the canvas draws them (#257): every tree passed (the
 * main tree, and in focus view its left, centre and right trees), through
 * children, spouses and ancestor-mode siblings. Focus view's `tree` is only the
 * paternal chain, so looking there alone missed the focus person, their
 * siblings and those siblings' children.
 */
export function findDrawnPerson(roots: unknown[], id: number): DrawnPersonFace | null {
    const stack = roots.filter(Boolean) as unknown[];
    while (stack.length > 0) {
        const n = stack.pop() as { id?: unknown; children?: unknown[]; spouses?: unknown[]; siblings?: unknown[] } | null;
        if (!n || typeof n !== 'object') continue;
        if (n.id === id) return n as DrawnPersonFace;
        for (const list of [n.children, n.spouses, n.siblings]) if (Array.isArray(list)) stack.push(...list);
    }
    return null;
}

/**
 * Which directions a chart can't follow, and the translation key that says why
 * (#376, #409, #410). The fan and the pedigree draw ancestors only and the
 * hourglass always shows both ways, so for all three the switch is off and shows
 * no choice: a lit Ancestors read as a setting the chart had taken from it.
 */
export function chartDirectionRule(chart: 'tree' | 'fan' | 'hourglass' | 'pedigree'): { blocked: readonly TreeMode[]; reason: 'fan_ancestors_only' | 'pedigree_ancestors_only' | 'hourglass_both_ways' | null } {
  switch (chart) {
    case 'fan': return { blocked: ['descendants', 'ancestors', 'focus'], reason: 'fan_ancestors_only' };
    case 'pedigree': return { blocked: ['descendants', 'ancestors', 'focus'], reason: 'pedigree_ancestors_only' };
    case 'hourglass': return { blocked: ['descendants', 'ancestors', 'focus'], reason: 'hourglass_both_ways' };
    default: return { blocked: [], reason: null };
  }
}
