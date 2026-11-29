import { describe, test, expect } from 'vitest';
import { computeStandardLayout } from '@/lib/tree/layout/standardLayout';
import {
  PERSON_CARD_WIDTH, BAR_CARD_WIDTH, BAR_CARD_HEIGHT, PARENT_STUB_WIDTH, PARENT_STUB_LENGTH,
} from '@/lib/tree/geometry';
import type { TreeNode, FlowNode, LayoutOutput } from '@/app/components/tree/types';

// #307 option 2d: Compact ancestors mark an unknown parent with a short stub
// above the card (father's a quarter in, mother's three quarters in) that takes
// no layout room, instead of the Even chart's card-sized slots.

const p = (id: number, sex: 'M' | 'F', extra: Partial<TreeNode> = {}): TreeNode =>
  ({ id, name: `P${id}`, photoMediaId: null, spouses: [], sex, birthYear: 2000 - id, ...extra });
const find = (out: LayoutOutput, id: string): FlowNode => {
  const n = out.nodes.find((m) => m.id === id);
  if (!n) throw new Error(`no node ${id}: ${out.nodes.map((m) => m.id).join(', ')}`);
  return n;
};
const stubs = (out: LayoutOutput) => out.nodes.filter((n) => n.data.stub).map((n) => n.id).sort();

// Ida's father Karl is known and his parents are both known; her mother is
// unknown. Karl's father Friedrich has no parents recorded; his mother Marie does.
const ida = p(1, 'F', {
  name: 'Ida Weber',
  children: [
    p(2, 'M', {
      name: 'Karl Weber',
      children: [
        p(3, 'M', { name: 'Friedrich Weber' }),
        p(4, 'F', { name: 'Marie Kurz', children: [p(5, 'M'), p(6, 'F')] }),
      ],
    }),
  ],
});

describe('Compact ancestors, vertical', () => {
  const out = computeStandardLayout(ida, 'ancestors', 'vertical');

  test('each unknown parent inside the chart gets one stub, on its side', () => {
    // Ida's mother, Friedrich's father and mother. Marie's parents are the deepest
    // row, so nobody there is marked (the chart stops, not the record).
    expect(stubs(out)).toEqual(['stub-1-1', 'stub-3-0', 'stub-3-1']);
  });

  test('the stub sits in the gap above the card', () => {
    const card = find(out, 'person-3');
    const father = find(out, 'stub-3-0');
    const mother = find(out, 'stub-3-1');
    expect(father.type).toBe('parentStub');
    expect(father.position.y + PARENT_STUB_LENGTH).toBe(card.position.y);
    expect(father.position.x + PARENT_STUB_WIDTH / 2).toBeCloseTo(card.position.x + PERSON_CARD_WIDTH / 4, 5);
    expect(mother.position.x + PARENT_STUB_WIDTH / 2).toBeCloseTo(card.position.x + PERSON_CARD_WIDTH * 3 / 4, 5);
  });

  test('a stub names the child and side, for the add-a-parent finder', () => {
    expect(find(out, 'stub-1-1').data.gapOf).toEqual({ childId: 1, slot: 1, childName: 'Ida Weber' });
    expect(find(out, 'stub-3-0').data.placeholder).toBe(true);
  });

  test('no stub behind a repeat card', () => {
    const t = p(1, 'F', { children: [p(2, 'M', { children: [p(3, 'M', { children: [p(9, 'M')] }), p(3, 'M', { repeat: true })] })] });
    const o = computeStandardLayout(t, 'ancestors', 'vertical');
    const repeatCard = o.nodes.find((n) => n.data.person.id === 3 && n.data.repeatOf);
    expect(repeatCard).toBeTruthy();
    const stubsOf3 = o.nodes.filter((n) => n.data.stub && n.data.gapOf?.childId === 3);
    // Only the full card's unknown mother, never the repeat's two.
    expect(stubsOf3.map((n) => n.data.gapOf?.slot)).toEqual([1]);
  });
});

describe('Compact ancestors, horizontal', () => {
  const out = computeStandardLayout(ida, 'ancestors', 'horizontal');

  test('the stub points right, toward the parents, father above mother', () => {
    const card = find(out, 'person-3');
    const father = find(out, 'stub-3-0');
    const mother = find(out, 'stub-3-1');
    expect(father.type).toBe('parentStubBar');
    expect(father.position.x).toBeCloseTo(card.position.x + BAR_CARD_WIDTH, 5);
    expect(father.position.y + PARENT_STUB_WIDTH / 2).toBeCloseTo(card.position.y + BAR_CARD_HEIGHT / 4, 5);
    expect(mother.position.y + PARENT_STUB_WIDTH / 2).toBeCloseTo(card.position.y + BAR_CARD_HEIGHT * 3 / 4, 5);
  });
});

describe('where stubs do not appear', () => {
  test('Even keeps its card-sized slots instead', () => {
    const out = computeStandardLayout(ida, 'ancestors', 'vertical', false, 'normal', 'even');
    expect(stubs(out)).toEqual([]);
    expect(out.nodes.some((n) => n.type === 'pedigreeGap')).toBe(true);
  });

  test('Even that falls back to Compact (two parent families) marks the others', () => {
    // Karl has three parents shown (birth and adoptive), so Even can't hold the
    // chart and Compact is used; Karl himself gets no stubs.
    const t = p(1, 'F', { children: [p(2, 'M', { children: [p(3, 'M', { children: [p(7, 'M')] }), p(4, 'F'), p(5, 'M')] })] });
    const out = computeStandardLayout(t, 'ancestors', 'vertical', false, 'normal', 'even');
    expect(out.nodes.some((n) => n.type === 'pedigreeGap')).toBe(false);
    expect(stubs(out)).toEqual(['stub-1-1', 'stub-3-1', 'stub-4-0', 'stub-4-1', 'stub-5-0', 'stub-5-1']);
  });

  test('descendants never get stubs', () => {
    const out = computeStandardLayout(p(1, 'M', { children: [p(2, 'F')] }), 'descendants', 'vertical');
    expect(stubs(out)).toEqual([]);
  });
});
