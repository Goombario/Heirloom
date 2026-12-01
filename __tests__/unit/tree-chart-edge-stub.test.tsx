/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { NodeProps } from 'reactflow';
import en from '@/messages/en.json';
import { ChartEdgeStubNode } from '@/app/components/tree/ChartEdgeStubNode';
import type { ChartEdgeStub, FlowNodeData } from '@/app/components/tree/types';

// #367: the way past the start person's edge of the chart. Invented family: Tom's
// birth parents Abe and Ida, adoptive parents Lou and May; children Carl and Dora
// with Ann, Gil with Bea.
const abeIda = { kind: 'Birth' as const, rootOn: 2, parents: [{ id: 2, name: 'Abe Smith', given: 'Abe' }, { id: 3, name: 'Ida Kerr', given: 'Ida' }] };
const louMay = { kind: 'Adoption' as const, rootOn: 4, parents: [{ id: 4, name: 'Lou Reed', given: 'Lou' }, { id: 5, name: 'May Reed', given: 'May' }] };
const ann = { id: 9, name: 'Ann Lee', given: 'Ann' };
const kids = [
  { id: 10, name: 'Carl Smith', given: 'Carl', birthYear: 1890, otherParent: ann },
  { id: 11, name: 'Dora Smith', given: 'Dora', birthYear: 1893, otherParent: ann },
];

function renderStub(stub: Partial<ChartEdgeStub>) {
  const onGo = vi.fn();
  const edgeStub: ChartEdgeStub = { direction: 'up', horizontal: false, rootName: 'Tom Smith', parentFamilies: [abeIda], children: [], onGo, ...stub };
  const utils = render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ChartEdgeStubNode {...({ id: 'chart-edge-stub', data: { person: { id: 1, name: 'Tom Smith', photoMediaId: null, spouses: [] }, edgeStub } } as unknown as NodeProps<FlowNodeData>)} />
    </NextIntlClientProvider>,
  );
  return { ...utils, onGo };
}

describe('chart-edge stub', () => {
  it("names the one parent family and goes straight to its first-listed partner", () => {
    const { getByRole, onGo } = renderStub({});
    const pill = getByRole('button', { name: /^Abe & Ida\s*, Go up to Tom Smith’s parents, Abe Smith & Ida Kerr$/ });
    expect(pill.querySelector('.tree-edge-stub__text')?.textContent).toBe('Abe & Ida');
    fireEvent.click(pill);
    expect(onGo).toHaveBeenCalledWith(2);
  });

  it('opens a menu of parent families when there are several, birth first', () => {
    const { getByRole, getAllByRole, onGo } = renderStub({ parentFamilies: [abeIda, louMay] });
    fireEvent.click(getByRole('button', { name: /Choose which of Tom Smith’s parent families to go up to$/ }));
    const items = getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(document, { key: 'End' });
    expect(document.activeElement).toBe(items[1]);
    expect(items.map((i) => i.textContent)).toEqual(['Abe Smith & Ida KerrBirth parents', 'Lou Reed & May ReedAdoptive parents']);
    fireEvent.click(items[1]);
    expect(onGo).toHaveBeenCalledWith(4);
  });

  it('lists the children below the Ancestors start person, with the other parent', () => {
    const { getByRole, getAllByRole, onGo } = renderStub({ direction: 'down', children: kids });
    const pill = getByRole('button', { name: /^Children · 2\s*, Choose which of Tom Smith’s 2 children to go down to$/ });
    expect(pill.querySelector('.tree-edge-stub__text')?.textContent).toBe('Children · 2');
    fireEvent.click(pill);
    expect(getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Carl Smith1890 · with Ann', 'Dora Smith1893 · with Ann']);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(() => getAllByRole('menuitem')).toThrow();
    expect(onGo).not.toHaveBeenCalled();
  });

  it('goes straight to an only child', () => {
    const { getByRole, onGo } = renderStub({ direction: 'down', children: [kids[0]] });
    fireEvent.click(getByRole('button', { name: /Go down to Carl Smith$/ }));
    expect(onGo).toHaveBeenCalledWith(10);
  });
});
