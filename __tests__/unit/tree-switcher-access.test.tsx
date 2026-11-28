/** @vitest-environment happy-dom */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import en from '@/messages/en.json';
import TreeSwitcher from '@/app/components/nav/TreeSwitcher';

const h = vi.hoisted(() => ({ tree: { activePermission: 'owner', activeTreeId: 1, activeOwnerName: null as string | null, activeOwnerEmail: null as string | null, activeTreeName: 'Kowalski', currentUserId: 1 } }));

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { name: 'Me', email: 'me@example.test' } } }) }));
vi.mock('@/lib/data', () => ({ DATA_MODE: 'server', getDataClient: vi.fn() }));
vi.mock('@/app/contexts/TreeContext', () => ({ useTree: () => h.tree }));
vi.mock('@/app/hooks/useTreeDisplayName', () => ({ useTreeDisplayName: () => (n: string | null | undefined) => n ?? '' }));
vi.mock('@/app/hooks/useSwitchTree', () => ({ useSwitchTree: () => vi.fn() }));
vi.mock('@/app/hooks/useMyTrees', () => ({ useMyTrees: () => ({ trees: [], refresh: vi.fn() }) }));
vi.mock('@/app/hooks/useActiveTreeName', () => ({ useActiveTreeName: () => 'Kowalski' }));
vi.mock('@/app/hooks/useSharedTrees', () => ({ useSharedTrees: () => [] }));
vi.mock('@/app/hooks/useDesktopMode', () => ({ useDesktopMode: () => false }));
vi.mock('@/app/components/ShareTreeButton', () => ({ default: () => null }));
vi.mock('@/app/components/useCachedResource', () => ({ useCachedResource: () => ({ data: null }) }));

const wrap = (variant: 'dropdown' | 'drawer') => render(
    <NextIntlClientProvider locale="en" messages={en}><TreeSwitcher variant={variant} /></NextIntlClientProvider>,
);

describe('tree switcher access (#289)', () => {
    beforeEach(() => { h.tree = { ...h.tree, activePermission: 'owner', activeOwnerName: null }; });

    it('keeps the tree icon and plain name for your own tree', () => {
        wrap('dropdown');
        const btn = screen.getByRole('button', { name: 'Switch tree: Kowalski' });
        expect(btn).not.toHaveAttribute('title');
        expect(btn.querySelector('[data-access]')).toBeNull();
    });

    it("shows a shared tree's access icon and says whose it is", () => {
        h.tree = { ...h.tree, activePermission: 'view', activeOwnerName: 'Ann' };
        wrap('dropdown');
        const btn = screen.getByRole('button', { name: "Switch tree: Kowalski · Ann's tree · View only" });
        expect(btn).toHaveAttribute('title', "Ann's tree · View only");
        expect(btn.querySelector('[data-access="view"]')).toHaveClass('tree-switcher__view-eye');
    });

    it('names a contributor and uses no amber for them', () => {
        h.tree = { ...h.tree, activePermission: 'contribute', activeOwnerName: 'Ann' };
        wrap('dropdown');
        const btn = screen.getByRole('button', { name: /Ann's tree · Contribute access/ });
        expect(btn.querySelector('[data-access="contribute"]')).not.toHaveClass('tree-switcher__view-eye');
    });

    it("puts the owner in the phone drawer's eyebrow", () => {
        h.tree = { ...h.tree, activePermission: 'edit', activeOwnerName: 'Ann' };
        wrap('drawer');
        expect(screen.getByText("Ann's tree")).toBeInTheDocument();
        expect(screen.queryByText('Your tree')).not.toBeInTheDocument();
    });
});
