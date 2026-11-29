/** @vitest-environment happy-dom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { RelativeLink } from '@/app/people/AddPersonDialog';

// #336: Add a relative from a card's menu keeps the reader on the tree.
const phone = vi.hoisted(() => ({ on: false }));
const calls = vi.hoisted(() => ({ addChild: vi.fn(), create: vi.fn(), revert: vi.fn(), relative: null as RelativeLink | null }));
const erik = {
    Id: 7, FirstName: 'Erik', LastName: 'Holm', parents: [],
    spouses: [{ family: { Id: 10, Partner1Id: 7, Partner2Id: 2, MarriageDate: '1899' }, person: { Id: 2, FirstName: 'Greta', LastName: 'Sand' }, children: [] }],
};
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => phone.on }));
vi.mock('@/lib/data', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/data')>()),
    getDataClient: async () => ({
        people: { get: async () => erik },
        families: { addChild: async (...a: unknown[]) => { calls.addChild(...a); return { auditIds: [31] }; }, create: calls.create },
        audit: { revert: calls.revert },
    }),
}));
vi.mock('@/app/components/ui', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/app/components/ui')>()),
    PersonFinder: ({ header, inline, onPick, onCreate }: {
        header: React.ReactNode; inline?: boolean;
        onPick: (p: { Id: number; FirstName: string; LastName: string; Sex: string | null }) => void;
        onCreate: (typed: string) => void;
    }) => (
        <div data-inline={inline ? 'yes' : 'no'}>
            {header}
            <button type="button" onClick={() => onPick({ Id: 5, FirstName: 'Olof', LastName: 'Holm', Sex: 'M' })}>Pick Olof</button>
            <button type="button" onClick={() => onCreate('Maja Holm')}>Create Maja</button>
        </div>
    ),
}));
// The forms are heavy: stand-ins that show what they were given.
vi.mock('next/dynamic', () => ({
    default: () => function Form({ relative }: { relative: RelativeLink }) {
        calls.relative = relative;
        return <div role="dialog" aria-label={relative.title}>{relative.relation} · {relative.initialName.first}/{relative.initialName.last}</div>;
    },
}));
vi.mock('@/app/components/ui/Sheet', () => ({
    Sheet: ({ title, children }: { title: string; children: React.ReactNode }) => <section aria-label={title}>{children}</section>,
}));

import { RelativeFinder } from '@/app/tree/RelativeFinder';

function view(role: 'child' | 'parent' = 'child') {
    const onChanged = vi.fn();
    const onClose = vi.fn();
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);
    render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
            <RelativeFinder pick={{ personId: 7, role, anchor }} treeId={1} canUndo onChanged={onChanged} onClose={onClose} />
        </NextIntlClientProvider>,
    );
    return { onChanged, onClose };
}

describe('RelativeFinder (#336)', () => {
    beforeEach(() => { phone.on = false; calls.addChild.mockReset(); calls.relative = null; });

    it('opens on the role from the menu, with the family choice on the latest marriage', async () => {
        view();
        expect(await screen.findByRole('button', { name: 'Pick Olof' })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: 'Child' })).toBeChecked();
        expect(screen.getByRole('combobox', { name: 'Family' })).toHaveTextContent('With Greta Sand');
    });

    it('links someone already in the tree to the chosen marriage and reloads in place', async () => {
        const { onChanged } = view();
        fireEvent.click(await screen.findByRole('button', { name: 'Pick Olof' }));
        await waitFor(() => expect(calls.addChild).toHaveBeenCalledWith(10, 5, 'Birth', 1));
        await waitFor(() => expect(onChanged).toHaveBeenCalled());
    });

    it('hands a new person to the Add person form with the name and relationship set', async () => {
        view();
        fireEvent.click(await screen.findByRole('button', { name: 'Create Maja' }));
        const dialog = await screen.findByRole('dialog', { name: 'Add a child for Erik Holm' });
        expect(dialog).toHaveTextContent('Child of Erik Holm and Greta Sand · Maja/Holm');
        await act(() => calls.relative!.onCreated({ id: 9, auditIds: [30], name: 'Maja Holm', sex: null }));
        expect(calls.addChild).toHaveBeenCalledWith(10, 9, 'Birth', 1);
    });

    it('shows no family choice for a parent', async () => {
        view('parent');
        await screen.findByRole('button', { name: 'Pick Olof' });
        expect(screen.queryByRole('combobox', { name: 'Family' })).toBeNull();
    });

    it('is a bottom sheet with the finder in it on a phone', async () => {
        phone.on = true;
        view();
        const sheet = await screen.findByRole('region', { name: 'Add a relative for Erik Holm' });
        expect(sheet.querySelector('[data-inline="yes"]')).not.toBeNull();
    });
});
