/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ReactFlowProvider, type NodeProps } from '@xyflow/react';
import en from '@/messages/en.json';
import PersonNode from '@/app/components/tree/PersonNode';
import PersonBarNode from '@/app/components/tree/PersonBarNode';
import type { FlowNodeData, FlowNode } from '@/app/components/tree/types';

vi.mock('@/app/contexts/TreeContext', () => ({ useTree: () => ({ activeTreeId: 1 }) }));

const person = { id: 7, name: 'Ada Moss', photoMediaId: null, sex: 'F', spouses: [], isDeceased: false };
const nodeProps = (data: Partial<FlowNodeData>) => ({ id: 'p7', data: { person, ...data } } as unknown as NodeProps<FlowNode>);

function renderCard(Card: React.ComponentType<NodeProps<FlowNode>>, data: Partial<FlowNodeData>) {
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ReactFlowProvider><Card {...nodeProps(data)} /></ReactFlowProvider>
        </NextIntlClientProvider>,
    );
}

// The Display menu's "Show living status" (#68): off hides only the mark; the card stays.
describe('tree card living-status mark', () => {
    for (const [name, Card] of [['portrait card', PersonNode], ['bar card', PersonBarNode]] as const) {
        it(`${name}: shows the mark by default and hides only the mark when off`, () => {
            const on = renderCard(Card, {});
            expect(on.container.querySelector('.status-mark')).not.toBeNull();
            on.unmount();

            const off = renderCard(Card, { showStatusMark: false });
            expect(off.container.querySelector('.status-mark')).toBeNull();
            expect(off.container.textContent).toContain('Ada');
        });
    }
});

// The Display menu's "Second name" (vertical cards): a smaller second line, a card
// 16px taller, and the dates on the card's bottom edge.
describe('portrait card second name line', () => {
    const card = (c: HTMLElement) => c.querySelector<HTMLElement>('.bg-card')!;

    it('off: no line and the 152px card', () => {
        const { container } = renderCard(PersonNode, {});
        expect(container.querySelector('.tree-card-second-name')).toBeNull();
        expect(card(container).style.height).toBe('152px');
    });

    it('on: shows the name in its own line, tagged with its script', () => {
        const { container } = renderCard(PersonNode, { secondNameOn: true, secondName: '陈伟' });
        const line = container.querySelector('.tree-card-second-name')!;
        expect(line.textContent).toBe('陈伟');
        expect(line.getAttribute('lang')).toBe('zh');
        expect(card(container).style.height).toBe('168px');
    });

    it('on with no name of that type: keeps an empty line so the row stays level', () => {
        const { container } = renderCard(PersonNode, { secondNameOn: true, secondName: null });
        expect(container.querySelector('.tree-card-second-name')!.textContent).toBe('');
        expect(card(container).style.height).toBe('168px');
    });

    it('Nickname: the main line is the original name', () => {
        const nick = { ...person, name: 'Ada “Dot” Moss' };
        const { container } = render(
            <NextIntlClientProvider locale="en" messages={en}>
                <ReactFlowProvider>
                    <PersonNode {...({ id: 'p7', data: { person: nick, secondNameOn: true, secondName: 'Dot', mainName: 'Ada Moss' } } as unknown as NodeProps<FlowNode>)} />
                </ReactFlowProvider>
            </NextIntlClientProvider>,
        );
        expect(container.textContent).toContain('Ada Moss');
        expect(container.textContent).not.toContain('“Dot”');
        expect(container.querySelector('.tree-card-second-name')!.textContent).toBe('Dot');
    });
});

// A repeat card (#13): faded, an "Also in this tree" chip, and no editor of its own.
describe('tree repeat card', () => {
    for (const [name, Card] of [['portrait card', PersonNode], ['bar card', PersonBarNode]] as const) {
        it(`${name}: shows the chip and opens nothing when clicked`, () => {
            const onPersonClick = vi.fn();
            const onPersonDoubleClick = vi.fn();
            const { container, getByRole } = renderCard(Card, { repeatOf: 'person-7', onPersonClick, onPersonDoubleClick, isSelected: true });
            const card = container.querySelector<HTMLElement>('.bg-card')!;
            expect(card.className).toContain('tree-card--repeat');
            expect(card.className).not.toContain('tree-card--target');
            getByRole('button', { name: 'Also in this tree' }).click();
            card.click();
            card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
            expect(onPersonClick).not.toHaveBeenCalled();
            expect(onPersonDoubleClick).not.toHaveBeenCalled();
        });

        it(`${name}: a full card has no chip`, () => {
            const { queryByRole } = renderCard(Card, {});
            expect(queryByRole('button', { name: 'Also in this tree' })).toBeNull();
        });
    }
});

// A faded step card (#350): a click opens the panel like any card, a double-click re-roots.
describe('tree step card', () => {
    for (const [name, Card] of [['portrait card', PersonNode], ['bar card', PersonBarNode]] as const) {
        it(`${name}: a card further down a step line is faded too`, () => {
            const { container } = renderCard(Card, { stepLine: true });
            expect(container.querySelector('.bg-card')!.className).toContain('tree-card--step');
        });

        it(`${name}: click selects, double-click re-roots, selection shows`, () => {
            const onPersonClick = vi.fn();
            const onPersonDoubleClick = vi.fn();
            const { container } = renderCard(Card, { person: { ...person, step: true }, onPersonClick, onPersonDoubleClick, isSidebarSelected: true } as Partial<FlowNodeData>);
            const card = container.querySelector<HTMLElement>('.bg-card')!;
            expect(card.className).toContain('tree-card--step');
            expect(card.className).toContain('tree-card--picked');
            card.click();
            expect(onPersonClick).toHaveBeenCalledWith(7, { shift: false });
            expect(onPersonDoubleClick).not.toHaveBeenCalled();
            card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
            expect(onPersonDoubleClick).toHaveBeenCalledWith(7);
        });
    }
});

// The same person on two full cards (#13): a link button that names the partner.
describe('tree twin card badge', () => {
    for (const [name, Card] of [['portrait card', PersonNode], ['bar card', PersonBarNode]] as const) {
        it(`${name}: names the partner the other card stands beside, and opens nothing`, () => {
            const onPersonClick = vi.fn();
            const { getByRole } = renderCard(Card, { twins: [{ nodeId: 'person-7-spouse0-of3', besideName: 'Sam Moss' }], onPersonClick });
            getByRole('button', { name: /also beside Sam Moss/ }).click();
            expect(onPersonClick).not.toHaveBeenCalled();
        });

        it(`${name}: no badge on a repeat card or a card with no twin`, () => {
            const repeat = renderCard(Card, { repeatOf: 'person-7', twins: [{ nodeId: 'person-7-spouse0-of3' }] });
            expect(repeat.container.querySelector('.tree-twin-badge')).toBeNull();
            repeat.unmount();
            expect(renderCard(Card, {}).container.querySelector('.tree-twin-badge')).toBeNull();
        });
    }
});

// Display › Under the name (#12): a fact in place of the dates, or a blank line.
describe('tree card line under the name', () => {
    const dated = { ...person, lifespan: { birth: '1890', death: '1960', deceased: true } };
    for (const [name, Card] of [['portrait card', PersonNode], ['bar card', PersonBarNode]] as const) {
        it(`${name}: shows the fact instead of the dates, and a blank line when there is none`, () => {
            const withFact = renderCard(Card, { person: dated, underName: 'occupation', underText: 'Seamstress' } as Partial<FlowNodeData>);
            expect(withFact.container.querySelector('.tree-card-under')!.textContent).toBe('Seamstress');
            expect(withFact.container.textContent).not.toContain('1890');
            withFact.unmount();

            const blank = renderCard(Card, { person: dated, underName: 'birthplace', underText: null } as Partial<FlowNodeData>);
            expect(blank.container.querySelector('.tree-card-under')!.textContent).toBe(' ');
            expect(blank.container.textContent).not.toContain('1890');
            blank.unmount();

            const dates = renderCard(Card, { person: dated } as Partial<FlowNodeData>);
            expect(dates.container.querySelector('.tree-card-under')).toBeNull();
            expect(dates.container.textContent).toContain('1890');
        });
    }
});
