/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ReactFlowProvider, type NodeProps } from '@xyflow/react';
import en from '@/messages/en.json';
import PedigreeGapNode from '@/app/components/tree/PedigreeGapNode';
import type { FlowNodeData, FlowNode } from '@/app/components/tree/types';

const blank = { id: 0, name: '', photoMediaId: null, spouses: [] };
const gapOf = { childId: 7, slot: 1 as const, childName: 'Ivy Holm' };

function renderGap(data: Partial<FlowNodeData>) {
    const props = { id: 'gap-7-1', type: 'pedigreeGap', data: { person: blank, placeholder: true, gapOf, ...data } } as unknown as NodeProps<FlowNode>;
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ReactFlowProvider><PedigreeGapNode {...props} /></ReactFlowProvider>
        </NextIntlClientProvider>,
    );
}

// #305: editors click an empty slot to add that parent; viewers get decoration only.
describe('PedigreeGapNode', () => {
    it('is a named button for editors that reports its child and side', () => {
        const onAddParent = vi.fn();
        renderGap({ onAddParent });
        fireEvent.click(screen.getByRole('button', { name: 'Add a parent for Ivy Holm' }));
        expect(onAddParent).toHaveBeenCalledWith(gapOf, expect.any(HTMLElement));
    });

    it('stays hidden decoration without the callback (view access)', () => {
        const { container } = renderGap({});
        expect(screen.queryByRole('button')).toBeNull();
        expect(container.querySelector('.tree-pedigree-gap')?.getAttribute('aria-hidden')).toBe('true');
    });
});
