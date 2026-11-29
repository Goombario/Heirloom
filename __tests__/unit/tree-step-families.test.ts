import { describe, test, expect } from 'vitest';
import { computeStandardLayout } from '@/lib/tree/layout/standardLayout';
import { withStepFamilies } from '@/lib/tree/layout/stepFamilies';
import { PERSON_CARD_WIDTH, MARRIAGE_JOIN_SIZE } from '@/lib/tree/geometry';
import type { TreeNode, Spouse, FlowNode, LayoutOutput } from '@/app/components/tree/types';

// #350: with the Display option on, a partner's other marriages are drawn faded
// beside them. Invented family: Walter married Clara (Abel, Bert); Clara had
// married Henry first (Daisy), and in one case Ivar too (Erik).

const p = (id: number, name: string, birthYear: number, extra: Partial<TreeNode> = {}): TreeNode =>
  ({ id, name, photoMediaId: null, spouses: [], birthYear, ...extra });
const sp = (id: number, name: string, extra: Partial<Spouse> = {}): Spouse => ({ id, name, photoMediaId: null, hasChildren: true, ...extra });

const clara = (two: boolean): Spouse => sp(2, 'Clara', {
  otherMarriage: true,
  otherFamilies: [
    { partner: sp(3, 'Henry'), children: [p(4, 'Daisy', 1877)] },
    ...(two ? [{ partner: sp(7, 'Ivar'), children: [p(8, 'Erik', 1879)] }] : []),
  ],
});
const walter = (two = false) => p(1, 'Walter', 1852, {
  spouses: [clara(two)],
  children: [p(5, 'Abel', 1883, { otherParentId: 2 }), p(6, 'Bert', 1885, { otherParentId: 2 })],
});

const layout = (t: TreeNode): LayoutOutput => computeStandardLayout(withStepFamilies(t), 'descendants', 'vertical');
const card = (out: LayoutOutput, personId: number): FlowNode => {
  const n = out.nodes.find((m) => m.type === 'person' && m.data.person.id === personId);
  if (!n) throw new Error(`no card for ${personId}`);
  return n;
};
const lineTo = (out: LayoutOutput, personId: number) => out.edges.find((e) => e.target === card(out, personId).id && e.type !== 'spouse')!;
const noOverlap = (out: LayoutOutput) => {
  const cards = out.nodes.filter((n) => n.type === 'person');
  for (const a of cards) for (const b of cards) {
    if (a === b || a.position.y !== b.position.y) continue;
    expect(Math.abs(a.position.x - b.position.x)).toBeGreaterThanOrEqual(PERSON_CARD_WIDTH);
  }
};

describe('one partner with one other marriage', () => {
  const out = layout(walter());

  test('the other spouse stands faded right after the partner, on a dashed line from them', () => {
    const c = card(out, 2), h = card(out, 3);
    expect(h.data.person).toMatchObject({ stepOf: 2 });
    expect(h.position.x).toBeGreaterThan(c.position.x);
    const line = out.edges.find((e) => e.type === 'spouse' && e.target === h.id)!;
    expect(line.source).toBe(c.id);
    expect(line.style?.strokeDasharray).toBe('5,5');
  });

  test("that marriage's child drops faded from the gap before the other spouse", () => {
    const d = card(out, 4);
    expect(d.data.person).toMatchObject({ step: true });
    const e = lineTo(out, 4);
    const join = out.nodes.find((n) => n.id === e.source)!;
    expect(join.type).toBe('marriageJoin');
    expect(join.data.joinOf).toEqual([2, 3]);
    const jx = join.position.x + MARRIAGE_JOIN_SIZE / 2;
    expect(jx).toBeGreaterThan(card(out, 2).position.x + PERSON_CARD_WIDTH);
    expect(jx).toBeLessThan(card(out, 3).position.x);
    expect(e.style?.strokeDasharray).toBe('6,4');
    expect(e.data?.shapeIndex).toBeUndefined();
  });

  test('nothing overlaps, the step-child follows the half-siblings, and the stack hint goes', () => {
    noOverlap(out);
    expect(card(out, 4).position.x).toBeGreaterThan(card(out, 6).position.x);
    expect(card(out, 2).data.person).not.toHaveProperty('otherMarriage');
  });

  test("Walter's own marriage keeps its plain line and children", () => {
    expect(lineTo(out, 5).style?.strokeDasharray).toBeUndefined();
    expect(out.nodes.find((n) => n.id === lineTo(out, 5).source)!.data.joinOf).toEqual([1, 2]);
  });
});

describe('one partner with two other marriages', () => {
  const out = layout(walter(true));
  test('each other spouse follows in turn, each marriage dropping from the gap before it', () => {
    const [c, h, i] = [card(out, 2), card(out, 3), card(out, 7)];
    expect(c.position.x).toBeLessThan(h.position.x);
    expect(h.position.x).toBeLessThan(i.position.x);
    const join = out.nodes.find((n) => n.id === lineTo(out, 8).source)!;
    expect(join.data.joinOf).toEqual([2, 7]);
    const jx = join.position.x + MARRIAGE_JOIN_SIZE / 2;
    expect(jx).toBeGreaterThan(h.position.x + PERSON_CARD_WIDTH);
    expect(jx).toBeLessThan(i.position.x);
    noOverlap(out);
  });
});

describe('below the start person, and off', () => {
  test('a partner further down the tree gets the same', () => {
    const out = layout(p(10, 'Root', 1820, { children: [walter()] }));
    expect(card(out, 3).data.person).toMatchObject({ stepOf: 2 });
    expect(out.nodes.find((n) => n.id === lineTo(out, 4).source)!.data.joinOf).toEqual([2, 3]);
    noOverlap(out);
  });

  test('without the option the chart is unchanged', () => {
    const t = walter();
    const plain = computeStandardLayout(t, 'descendants', 'vertical');
    expect(plain.nodes.some((n) => n.data.person.id === 3)).toBe(false);
    expect(withStepFamilies(p(1, 'Solo', 1900))).toEqual(p(1, 'Solo', 1900));
  });
});
