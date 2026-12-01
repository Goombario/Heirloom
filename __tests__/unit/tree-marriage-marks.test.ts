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
      const rings = card(out, 1, false).data.marriageRings!;
      expect(rings.map((r) => r.n)).toEqual([1, 2]);
      expect(rings[0].lane).toBeLessThan(rings[1].lane);
      const [ann, bea] = [card(out, 2, true).data.marriageBadge!, card(out, 3, true).data.marriageBadge!];
      expect([ann.n, bea.n, ann.ofName]).toEqual([1, 2, 'Tom']);
      expect([ann.lane, bea.lane]).toEqual([rings[0].lane, rings[1].lane]);
      expect(ann.color).toBe(rings[0].color);
      const lines = out.edges.filter((e) => e.type === 'spouse').map((e) => (e.data as { couple?: number[] }).couple);
      expect(lines).toEqual([[1, 2], [1, 3]]);
    });
  }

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
