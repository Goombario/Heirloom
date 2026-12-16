/** @vitest-environment happy-dom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { LONG_PRESS_MS, usePersonMenuGestures, type PersonMenuRequest } from '@/app/components/tree/usePersonMenuGestures';
import { TreePersonMenu, type TreePersonMenuActions } from '@/app/tree/TreePersonMenu';
import { addRoleFrom } from '@/app/people/view/addRoleParam';

vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));

function Canvas({ onMenu, onCardClick }: { onMenu: (r: PersonMenuRequest) => void; onCardClick?: () => void }) {
    const g = usePersonMenuGestures(onMenu);
    return (
        <div {...g}>
            <div className="react-flow__node" tabIndex={0} data-testid="node">
                <div data-person-id="7" onClick={onCardClick}>Anna</div>
            </div>
        </div>
    );
}

describe('tree person menu gestures (#257)', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('opens on a right-click at the pointer, and Shift keeps the browser menu', () => {
        const onMenu = vi.fn();
        render(<Canvas onMenu={onMenu} />);
        const shifted = fireEvent.contextMenu(screen.getByText('Anna'), { shiftKey: true, clientX: 5, clientY: 5 });
        expect(shifted).toBe(true);
        expect(onMenu).not.toHaveBeenCalled();
        fireEvent.contextMenu(screen.getByText('Anna'), { clientX: 0, clientY: 0 });
        expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ personId: 7, via: 'keyboard' }));
    });

    it('opens from the context-menu key on the focused node', () => {
        const onMenu = vi.fn();
        render(<Canvas onMenu={onMenu} />);
        fireEvent.contextMenu(screen.getByTestId('node'));
        expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ personId: 7, via: 'keyboard' }));
    });

    it('opens on a 500 ms long press, but not when the finger drags', () => {
        vi.useFakeTimers();
        const onMenu = vi.fn();
        const onCardClick = vi.fn();
        render(<Canvas onMenu={onMenu} onCardClick={onCardClick} />);
        const card = screen.getByText('Anna');
        fireEvent.pointerDown(card, { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 10 });
        fireEvent.pointerMove(card, { pointerType: 'touch', pointerId: 1, clientX: 30, clientY: 10 });
        act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
        expect(onMenu).not.toHaveBeenCalled();
        fireEvent.pointerDown(card, { pointerType: 'touch', pointerId: 2, clientX: 10, clientY: 10 });
        act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
        expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ personId: 7, via: 'touch' }));
        // The click the press ends in doesn't also select the card.
        fireEvent.click(card);
        expect(onCardClick).not.toHaveBeenCalled();
    });

    it('opens on a fan chart segment, an SVG path carrying the person', () => {
        const onMenu = vi.fn();
        function Fan() {
            const g = usePersonMenuGestures(onMenu);
            return <svg {...g}><path data-testid="seg" data-person-id="7" tabIndex={0} d="M0,0" /></svg>;
        }
        render(<Fan />);
        const seg = screen.getByTestId('seg');
        fireEvent.contextMenu(seg, { clientX: 0, clientY: 0 });
        expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ personId: 7, card: seg }));
    });
});

describe('tree person menu (#257)', () => {
    const actions = (): Required<TreePersonMenuActions> => ({
        open: vi.fn(), focus: vi.fn(), relate: vi.fn(), quickEdit: vi.fn(), addRelative: vi.fn(), copyLink: vi.fn(), report: vi.fn(),
    });
    const card = () => { const d = document.createElement('div'); document.body.append(d); return d; };
    const wrap = (a: TreePersonMenuActions, onClose = vi.fn()) => render(
        <NextIntlClientProvider locale="en" messages={en}>
            <TreePersonMenu request={{ personId: 7, x: 10, y: 10, via: 'pointer', card: card() }} name="Anna Kowalski"
                lifespan={{ birth: '1880', death: '1950', deceased: true }} actions={a} onClose={onClose} />
        </NextIntlClientProvider>,
    );

    it('heads with the name and dates and lists every action for an editor', () => {
        const a = actions();
        wrap(a);
        const menu = screen.getByRole('menu', { name: 'Actions for Anna Kowalski' });
        expect(menu).toHaveTextContent('1880');
        for (const name of ['Open page', 'Focus here', 'Check relation', 'Quick edit', 'Add a relative', 'Print a report', 'Copy link']) {
            expect(screen.getByRole('menuitem', { name: new RegExp(name) })).toBeInTheDocument();
        }
        fireEvent.click(screen.getByRole('menuitem', { name: /Quick edit/ }));
        expect(a.quickEdit).toHaveBeenCalled();
    });

    it('opens Add a relative with the arrow key and adds a sibling', () => {
        const a = actions();
        wrap(a);
        const add = screen.getByRole('menuitem', { name: /Add a relative/ });
        add.focus();
        fireEvent.keyDown(add, { key: 'ArrowRight' });
        fireEvent.click(screen.getByRole('menuitem', { name: 'Sibling' }));
        expect(a.addRelative).toHaveBeenCalledWith('sibling');
    });

    it('leaves out the editing items on a View only tree', () => {
        wrap({ open: vi.fn(), focus: vi.fn(), copyLink: vi.fn() });
        expect(screen.queryByRole('menuitem', { name: /Quick edit/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('menuitem', { name: /Add a relative/ })).not.toBeInTheDocument();
    });

    it('closes on Esc', () => {
        const onClose = vi.fn();
        wrap(actions(), onClose);
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
        expect(onClose).toHaveBeenCalled();
    });

    it('a right-click on another card while open opens that card’s menu', () => {
        const other = document.createElement('div');
        other.dataset.personId = '9';
        document.body.append(other);
        const onReopen = vi.fn();
        const onClose = vi.fn();
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <TreePersonMenu request={{ personId: 7, x: 10, y: 10, via: 'pointer', card: card() }} name="Anna Kowalski"
                    actions={actions()} onClose={onClose} onReopen={onReopen} />
            </NextIntlClientProvider>,
        );
        const layer = document.querySelector<HTMLElement>('.fixed.inset-0')!;
        let under: Element[] = [layer, other];
        // happy-dom has no hit testing.
        Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => under });
        fireEvent.contextMenu(layer, { clientX: 40, clientY: 50 });
        expect(onReopen).toHaveBeenCalledWith(expect.objectContaining({ personId: 9, x: 40, y: 50, card: other }));
        under = [layer];
        fireEvent.contextMenu(layer, { clientX: 1, clientY: 1 });
        expect(onClose).toHaveBeenCalled();
        delete (document as { elementsFromPoint?: unknown }).elementsFromPoint;
        other.remove();
    });

    it('on the fan chart: Centre the fan here, no Check relation, and nothing to centre on the centre person', () => {
        const a = actions();
        const fanMenu = (acts: TreePersonMenuActions) => render(
            <NextIntlClientProvider locale="en" messages={en}>
                <TreePersonMenu request={{ personId: 7, x: 10, y: 10, via: 'pointer', card: card() }} name="Anna Kowalski"
                    actions={acts} focusLabel={en.treeView.fan_centre_here} onClose={vi.fn()} />
            </NextIntlClientProvider>,
        );
        const { unmount } = fanMenu({ ...a, relate: undefined });
        expect(screen.queryByRole('menuitem', { name: /Focus here/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('menuitem', { name: /Check relation/ })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('menuitem', { name: en.treeView.fan_centre_here }));
        expect(a.focus).toHaveBeenCalled();
        unmount();
        fanMenu({ open: vi.fn(), copyLink: vi.fn() });
        expect(screen.queryByRole('menuitem', { name: en.treeView.fan_centre_here })).not.toBeInTheDocument();
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'f' });
    });

    it('takes F for Focus here', () => {
        const a = actions();
        wrap(a);
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'f' });
        expect(a.focus).toHaveBeenCalled();
    });
});

describe('the person page ?add= role', () => {
    it('round-trips the role and ignores anything else', () => {
        expect(addRoleFrom(new URLSearchParams('id=7&add=partner'))).toBe('partner');
        expect(addRoleFrom(new URLSearchParams('add=cousin'))).toBeNull();
    });
});
