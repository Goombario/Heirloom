/** @vitest-environment happy-dom */
// A date box commits only when it loses focus, so an editor's own dirty state
// can't see a date that was typed and not yet blurred. Escape must still ask
// before throwing it away (#861 item 1). These use the real DateInput.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/contexts/TreeContext', () => ({ useTree: () => ({ activeTreeId: 1, activePermission: 'owner' }) }));
vi.mock('@/lib/data', () => ({
    getDataClient: async () => ({ places: { pinChains: async () => ({}) } }),
}));
vi.mock('@/app/components/LanguageProvider', () => ({
    useLanguage: () => ({ language: 'en', setLanguage: vi.fn() }),
}));
vi.mock('@/app/components/LocationField', () => ({
    default: ({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) => (
        <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    ),
}));
vi.mock('@/app/components/PersonPicker', () => ({ default: () => <div /> }));

import { HeroIdentityEditor } from '@/app/people/view/HeroIdentityEditor';
import InlineEventEditor from '@/app/components/InlineEventEditor';
import InlineMarriageEditor from '@/app/families/view/InlineMarriageEditor';
import type { Person } from '@/lib/db/schema';

const person = {
    Id: 7, FirstName: 'Ada', LastName: 'Lovelace', Sex: 'F', IsDeceased: 0,
    BirthDate: '10 DEC 1815', BirthPlace: 'London', DeathDate: null, DeathPlace: null,
} as never;
const partner = (Id: number) => ({ Id, FirstName: 'A', LastName: 'B' } as Person);

/** Type into the date box labelled `label` and press Escape without leaving it. */
function typeThenEscape(label: string | RegExp, text: string) {
    const box = screen.getByLabelText(label);
    box.focus();
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: text } });
    fireEvent.keyDown(box, { key: 'Escape' });
}

/** The app's own discard dialog (#428 F10); next-intl is mocked to echo keys. */
const discardPrompt = () => screen.queryByText('discard_changes_title');

afterEach(() => vi.unstubAllGlobals());

describe('Escape with a typed, unblurred date (#861)', () => {
    it('asks in the person hero editor', async () => {
        const onCancel = vi.fn();
        render(<HeroIdentityEditor person={person} onSave={vi.fn(async () => {})} onDelete={vi.fn()} onCancel={onCancel} saving={false} canDelete />);
        typeThenEscape('death_date', '1852');
        expect(await screen.findByText('discard_changes_title')).toBeInTheDocument();
        expect(onCancel).not.toHaveBeenCalled();
    });

    it('cancels when the discard is confirmed', async () => {
        const onCancel = vi.fn();
        render(<HeroIdentityEditor person={person} onSave={vi.fn(async () => {})} onDelete={vi.fn()} onCancel={onCancel} saving={false} canDelete />);
        typeThenEscape('death_date', '1852');
        fireEvent.click(await screen.findByRole('button', { name: 'discard_changes' }));
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('does not ask when nothing was typed', () => {
        const onCancel = vi.fn();
        render(<HeroIdentityEditor person={person} onSave={vi.fn(async () => {})} onDelete={vi.fn()} onCancel={onCancel} saving={false} canDelete />);
        fireEvent.keyDown(screen.getByLabelText('death_date'), { key: 'Escape' });
        expect(discardPrompt()).toBeNull();
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('asks in the inline event editor', async () => {
        const onCancel = vi.fn();
        render(<InlineEventEditor target={{ kind: 'person', personId: 1 }} defaultType="RESI" onCancel={onCancel} onSaved={vi.fn()} />);
        // The desktop panel labels its date box "Date" through <label for>.
        typeThenEscape('field_date', '1901');
        expect(await screen.findByText('discard_changes_title')).toBeInTheDocument();
        expect(onCancel).not.toHaveBeenCalled();
    });

    it('asks in the inline marriage editor', async () => {
        const onCancel = vi.fn();
        render(<InlineMarriageEditor familyId={1} treeId={1} marriageDate={null} marriagePlace={null} kindLabel="Marriage" canDelete={false} onCancel={onCancel} onSaved={vi.fn()} />);
        typeThenEscape(/field_date/, '1920');
        expect(await screen.findByText('discard_changes_title')).toBeInTheDocument();
        expect(onCancel).not.toHaveBeenCalled();
    });
});

describe('Escape in a SelectField inside the event editor (#190)', () => {
    // In the app, Next roots React at `document`, so the SelectField's
    // stopPropagation does not keep the editor's own document listener from
    // running. These dispatch on the body, outside React, to model that.
    function escape(prevented: boolean) {
        const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        if (prevented) ev.preventDefault();
        document.body.dispatchEvent(ev);
    }

    it('leaves the editor open when the Escape already closed a listbox', () => {
        const onCancel = vi.fn();
        render(<InlineEventEditor target={{ kind: 'person', personId: 1 }} defaultType="RESI" onCancel={onCancel} onSaved={vi.fn()} />);
        escape(true);
        expect(onCancel).not.toHaveBeenCalled();
        escape(false);
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('opening the Kind of date list and pressing Escape closes only the list', () => {
        const onCancel = vi.fn();
        render(<InlineEventEditor target={{ kind: 'person', personId: 1 }} defaultType="RESI" onCancel={onCancel} onSaved={vi.fn()} />);
        const triggers = screen.getAllByRole('combobox');
        const kind = triggers[triggers.length - 1];
        fireEvent.keyDown(kind, { key: 'ArrowDown' });
        expect(screen.getByRole('listbox')).toBeInTheDocument();
        fireEvent.keyDown(kind, { key: 'Escape' });
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
        expect(onCancel).not.toHaveBeenCalled();
    });
});
