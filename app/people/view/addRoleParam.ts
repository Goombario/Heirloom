import type { FamilyRole } from './mobile/familyLinks';

const ROLES: readonly FamilyRole[] = ['parent', 'partner', 'child', 'sibling'];

/** The person page opened to add a relative (`?add=parent`, #257). */
export function addRoleFrom(params: { get(name: string): string | null }): FamilyRole | null {
    const v = params.get('add');
    return v && (ROLES as readonly string[]).includes(v) ? (v as FamilyRole) : null;
}

/** `?add=` on the page as it was opened; read once, when the person's family panel mounts. */
export function addRoleOnLoad(): FamilyRole | null {
    return typeof window === 'undefined' ? null : addRoleFrom(new URLSearchParams(window.location.search));
}

/** Drops `?add=` once the form it opened closes, so a reload doesn't reopen it. */
export function clearAddParam(): void {
    try {
        const url = new URL(window.location.href);
        if (!url.searchParams.has('add')) return;
        url.searchParams.delete('add');
        window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* nothing to clear */ }
}
