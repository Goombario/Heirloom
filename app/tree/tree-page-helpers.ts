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
