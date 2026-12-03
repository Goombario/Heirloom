import { describe, test, expect } from 'vitest';
import { computeStandardLayout } from '@/lib/tree/layout/standardLayout';
import { withStepFamilies } from '@/lib/tree/layout/stepFamilies';
import type { TreeNode, Spouse, LayoutOutput, FlowNode } from '@/app/components/tree/types';

// #368: who married whom. Invented family: Tom married Ann (Carl), then Bea (Gil).
const p = (id: number, name: string, birthYear: number, extra: Partial<TreeNode> = {}): TreeNode =>
  ({ id, name, photoMediaId: null, spouses: [], birthYear, ...extra });
const sp = (id: number, name: string, extra: Partial<Spouse> = {}): Spouse => ({ id, name, photoMediaId: null, hasChildren: true, ...extra });
const tom = (spouses: Spouse[]) => p(1, 'Tom', 1868, {
  spouses,
  children: [p(5, 'Carl', 1890, { otherParentId: 2 }), p(6, 'Gil', 1899, { otherParentId: 3 })],
});
const card = (out: LayoutOutput, id: number, spouse: boolean): FlowNode =>
  out.nodes.find((n) => n.type?.startsWith('person') && n.data.person.id === id && !!n.data.isSpouse === spouse)!;

describe('numbered marriages', () => {
  for (const orientation of ['vertical', 'horizontal'] as const) {
    test(`${orientation}: a ring per marriage on the person, the same number on each partner, on its lane`, () => {
      const out = computeStandardLayout(tom([sp(2, 'Ann', { marriageYear: 1889 }), sp(3, 'Bea')]), 'descendants', orientation);
      // The partner beside Tom gets one mark in the gap; the later one a ring and a badge.
      const rings = card(out, 1, false).data.marriageRings!;
      expect(rings.map((r) => r.n)).toEqual([2]);
      const [ann, bea] = [card(out, 2, true).data.marriageBadge!, card(out, 3, true).data.marriageBadge!];
      expect([ann.n, bea.n, ann.ofName]).toEqual([1, 2, 'Tom']);
      expect(ann.gap).toBeGreaterThan(0);
      expect(bea.gap).toBeUndefined();
      // Lanes stack ascending: the first marriage is the lowest line.
      expect(ann.lane).toBeGreaterThan(bea.lane);
      expect(bea.lane).toBe(rings[0].lane);
      expect(bea.color).toBe(rings[0].color);
      const lines = out.edges.filter((e) => e.type === 'spouse').map((e) => (e.data as { couple?: number[] }).couple);
      expect(lines).toEqual([[1, 2], [1, 3]]);
    });
  }

  // ADR 0059: a childless marriage is coloured too, so the lines and marks of a
  // person with two or more partners always tell the marriages apart.
  test('a childless partner still gets their own colour, and the children theirs', () => {
    const out = computeStandardLayout(p(1, 'Tom', 1868, {
      spouses: [sp(2, 'Ann'), sp(3, 'Bea', { hasChildren: false })],
      children: [p(5, 'Carl', 1890, { otherParentId: 2 })],
    }), 'descendants', 'vertical');
    const [ann, bea] = [card(out, 2, true).data.marriageBadge!, card(out, 3, true).data.marriageBadge!];
    expect(ann.color).not.toBe('var(--color-tree-edge)');
    expect(bea.color).not.toBe('var(--color-tree-edge)');
    expect(ann.color).not.toBe(bea.color);
    const carl = out.edges.find((e) => e.target === card(out, 5, false).id)!;
    expect(carl.style?.stroke).toBe(ann.color);
    expect((carl.data as { shapeIndex?: number }).shapeIndex).toBe(0);
  });

  test('every partner card names who they married, for the hover tip', () => {
    const out = computeStandardLayout(p(1, 'Tom', 1868, { spouses: [sp(2, 'Ann')] }), 'descendants', 'vertical');
    expect(card(out, 2, true).data.coupleOf).toBe('Tom');
  });

  test('one partner gets no marks', () => {
    const out = computeStandardLayout(p(1, 'Tom', 1868, { spouses: [sp(2, 'Ann')] }), 'descendants', 'vertical');
    expect(card(out, 1, false).data.marriageRings).toBeUndefined();
    expect(card(out, 2, true).data.marriageBadge).toBeUndefined();
  });

  test("a partner's other spouse (#350) is not numbered and doesn't count", () => {
    const bea = sp(3, 'Bea', { otherFamilies: [{ partner: sp(4, 'Ned'), children: [] }] });
    const out = computeStandardLayout(withStepFamilies(p(1, 'Tom', 1868, { spouses: [bea] })), 'descendants', 'vertical');
    expect(card(out, 1, false).data.marriageRings).toBeUndefined();
    expect(card(out, 4, true).data.marriageBadge).toBeUndefined();
  });
});

// An ancestors chart whose start person has two partners: the lines up to their
// parents belong to no marriage, so they carry no branch shape (colourblind marks).
describe('ancestors with a twice-married start person', () => {
  test('the lines to the parents are plain, with no branch shape', () => {
    const start = p(1, 'Tom', 1868, {
      spouses: [sp(2, 'Ann'), sp(3, 'Bea')],
      children: [p(7, 'Olaf', 1840, { sex: 'M' }), p(8, 'Una', 1842, { sex: 'F' })],
    });
    for (const orientation of ['vertical', 'horizontal'] as const) {
      const out = computeStandardLayout(start, 'ancestors', orientation);
      const up = out.edges.filter((e) => e.target === 'person-7' || e.target === 'person-8');
      expect(up).toHaveLength(2);
      for (const e of up) {
        expect(e.type).not.toBe('branch');
        expect((e.data as { shapeIndex?: number } | undefined)?.shapeIndex).toBeUndefined();
      }
    }
  });
});
