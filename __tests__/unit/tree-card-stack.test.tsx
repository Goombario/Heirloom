/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ReactFlowProvider, type NodeProps } from '@xyflow/react';
import en from '@/messages/en.json';
import PersonNode from '@/app/components/tree/PersonNode';
import PersonBarNode from '@/app/components/tree/PersonBarNode';
import type { FlowNodeData, FlowNode } from '@/app/components/tree/types';

vi.mock('@/app/contexts/TreeContext', () => ({ useTree: () => ({ activeTreeId: 1 }) }));

// #349: a partner who had another marriage not drawn here shows a stack behind
// the card; activating it re-roots the tree on them.
const clara = { id: 7, name: 'Clara Moss', photoMediaId: null, sex: 'F', hasChildren: true, otherMarriage: true as const };

function renderCard(Card: React.ComponentType<NodeProps<FlowNode>>, data: Partial<FlowNodeData>) {
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ReactFlowProvider><Card {...({ id: 'p7', data: { person: clara, ...data } } as unknown as NodeProps<FlowNode>)} /></ReactFlowProvider>
        </NextIntlClientProvider>,
    );
}

describe('stacked-card hint', () => {
    for (const [name, Card] of [['portrait card', PersonNode], ['bar card', PersonBarNode]] as const) {
        it(`${name}: a named button that re-roots on the partner`, () => {
            const onPersonDoubleClick = vi.fn();
            const onPersonClick = vi.fn();
            const { getByRole } = renderCard(Card, { isSpouse: true, onPersonDoubleClick, onPersonClick });
            const stack = getByRole('button', { name: 'Show Clara Moss’s other marriages' });
            fireEvent.click(stack);
            expect(onPersonDoubleClick).toHaveBeenCalledWith(7);
            expect(onPersonClick).not.toHaveBeenCalled();
        });
    }

    it('none on a main card, a repeat card, or without the flag', () => {
        for (const data of [{}, { isSpouse: true, repeatOf: 'p1' }, { isSpouse: true, person: { ...clara, otherMarriage: undefined } }] as Partial<FlowNodeData>[]) {
            const { container, unmount } = renderCard(PersonNode, { onPersonDoubleClick: vi.fn(), ...data });
            expect(container.querySelector('.tree-card-stack')).toBeNull();
            unmount();
        }
    });
});
