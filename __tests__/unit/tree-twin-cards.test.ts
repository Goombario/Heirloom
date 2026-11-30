import { describe, test, expect } from 'vitest';
import { getLayoutMode } from '@/lib/tree/layout/registry';
import { markTwinCards } from '@/lib/tree/layout/twinCards';
import type { TreeNode, Spouse, FlowNode } from '@/app/components/tree/types';

// #13: brothers Tom and Sam, sons of Olga, married Rosa in turn; Sam and Rosa
// had Kit. Rosa is a full card beside each brother, and each card links to the
// other. Invented family.

const node = (id: number, name: string, extra: Partial<TreeNode> = {}): TreeNode =>
  ({ id, name, photoMediaId: null, spouses: [], ...extra });
const sp = (id: number, name: string, hasChildren: boolean): Spouse => ({ id, name, photoMediaId: null, hasChildren });

const olga = node(1, 'Olga', {
  birthYear: 1830,
  children: [
    node(2, 'Tom', { birthYear: 1850, spouses: [sp(4, 'Rosa', false)] }),
    node(3, 'Sam', { birthYear: 1852, spouses: [sp(4, 'Rosa', true)], children: [node(7, 'Kit', { birthYear: 1881, otherParentId: 4 })] }),
  ],
});

const cardsOf = (nodes: FlowNode[], id: number) => nodes.filter((n) => n.type === 'person' && n.data.person.id === id);

describe('same person on two full cards', () => {
  const out = getLayoutMode('descendants').compute({ tree: olga, orientation: 'vertical' });

  test('each of Rosa\'s cards links to the other, naming the brother it stands beside', () => {
    const rosa = cardsOf(out.nodes, 4);
    expect(rosa).toHaveLength(2);
    const [a, b] = rosa;
    expect(a.data.twins).toEqual([{ nodeId: b.id, besideName: b.id.endsWith('-of2') ? 'Tom' : 'Sam' }]);
    expect(b.data.twins).toEqual([{ nodeId: a.id, besideName: a.id.endsWith('-of2') ? 'Tom' : 'Sam' }]);
  });

  test('people on one card get no badge', () => {
    for (const id of [1, 2, 3, 7]) expect(cardsOf(out.nodes, id).every((n) => n.data.twins === undefined)).toBe(true);
  });

  test('a repeat card keeps its own pill and is never a twin', () => {
    const t = node(1, 'Olga', { children: [node(3, 'Sam', { spouses: [sp(4, 'Rosa', true)] }), node(3, 'Sam', { repeat: true })] });
    const marked = getLayoutMode('descendants').compute({ tree: t, orientation: 'vertical' });
    expect(cardsOf(marked.nodes, 3).every((n) => n.data.twins === undefined)).toBe(true);
  });

  test('leaves a layout with no twins untouched', () => {
    const plain = getLayoutMode('descendants').compute({ tree: node(1, 'Olga'), orientation: 'vertical' });
    expect(markTwinCards(plain)).toBe(plain);
  });
});
