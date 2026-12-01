import { describe, test, expect } from 'vitest';
import { computeStandardLayout } from '@/lib/tree/layout/standardLayout';
import { withStepFamilies, withoutStepChildren } from '@/lib/tree/layout/stepFamilies';
import { PERSON_CARD_WIDTH } from '@/lib/tree/geometry';
import type { TreeNode, Spouse, FlowNode, LayoutOutput } from '@/app/components/tree/types';

// #350: with the Display option on, a partner's other marriages are drawn faded
// beside them. Invented family: Walter married Clara (Abel, Bert); Clara had
// married Henry first (Daisy), and in one case Ivar too (Erik). Since #366 (N1)
// the switch draws only the other spouse; Daisy and Erik come from the service
// as Walter's implied stepchildren (on Clara), and "Show step-children" owns them.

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
const walter = (two = false, stepKids = true) => p(1, 'Walter', 1852, {
  spouses: [clara(two)],
  children: [
    p(5, 'Abel', 1883, { otherParentId: 2 }), p(6, 'Bert', 1885, { otherParentId: 2 }),
    ...(stepKids ? [p(4, 'Daisy', 1877, { otherParentId: 2, step: true as const })] : []),
    ...(stepKids && two ? [p(8, 'Erik', 1879, { otherParentId: 2, step: true as const })] : []),
  ],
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

  test("that marriage's child hangs faded from the other spouse's card", () => {
    const d = card(out, 4);
    expect(d.data.person).toMatchObject({ step: true });
    const e = lineTo(out, 4);
    // Not from the join: a drop there could land on a sibling's line.
    expect(e.source).toBe(card(out, 3).id);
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
  test('each other spouse follows in turn, each over their own child', () => {
    const [c, h, i] = [card(out, 2), card(out, 3), card(out, 7)];
    expect(c.position.x).toBeLessThan(h.position.x);
    expect(h.position.x).toBeLessThan(i.position.x);
    expect(lineTo(out, 4).source).toBe(h.id);
    expect(lineTo(out, 8).source).toBe(i.id);
    noOverlap(out);
  });
});

describe('below the start person, and off', () => {
  test('a partner further down the tree gets the same', () => {
    const out = layout(p(10, 'Root', 1820, { children: [walter()] }));
    expect(card(out, 3).data.person).toMatchObject({ stepOf: 2 });
    expect(lineTo(out, 4).source).toBe(card(out, 3).id);
    noOverlap(out);
  });

  test('with Show step-children off, only the other spouse is drawn', () => {
    const out = layout(walter(false, false));
    expect(card(out, 3).data.person).toMatchObject({ stepOf: 2 });
    expect(out.nodes.some((n) => n.type === 'person' && n.data.person.id === 4)).toBe(false);
    noOverlap(out);
  });

  test("a stepchild not from that marriage stays on the partner's card", () => {
    const t = walter();
    t.children!.push(p(11, 'Gus', 1880, { otherParentId: 2, step: true }));
    const out = layout(t);
    expect(lineTo(out, 4).source).toBe(card(out, 3).id);
    expect(lineTo(out, 11).source).toBe(card(out, 2).id);
  });

  test('without the option the chart is unchanged', () => {
    const t = walter();
    const plain = computeStandardLayout(t, 'descendants', 'vertical');
    expect(plain.nodes.some((n) => n.data.person.id === 3)).toBe(false);
    expect(withStepFamilies(p(1, 'Solo', 1900))).toEqual(p(1, 'Solo', 1900));
  });
});

describe("Display › Show step-children off", () => {
  const tom = p(1, 'Tom', 1950, {
    spouses: [sp(2, 'Bea')],
    children: [
      p(5, 'Cal', 1975, { otherParentId: 2 }),
      p(6, 'Eve', 1976, { otherParentId: 2, step: true, children: [p(9, 'Ivy', 2001)] }),
    ],
  });

  test('drops the stepchild and everything below her, keeping his own children', () => {
    const out = withoutStepChildren(tom);
    expect(out.children?.map((c) => c.id)).toEqual([5]);
  });

  test('stacks the card of the partner the hidden stepchild hangs from', () => {
    const out = withoutStepChildren(tom);
    expect(out.spouses?.[0].otherMarriage).toBe(true);
    expect(tom.spouses?.[0].otherMarriage).toBeUndefined();
  });

  test('a partner with no hidden children gets no stack', () => {
    const t = p(1, 'Tom', 1950, {
      spouses: [sp(2, 'Bea'), sp(3, 'Ann')],
      children: [p(5, 'Cal', 1975, { otherParentId: 3 }), p(6, 'Eve', 1976, { otherParentId: 2, step: true })],
    });
    const out = withoutStepChildren(t);
    expect(out.spouses?.map((s) => !!s.otherMarriage)).toEqual([true, false]);
  });

  test('leaves a tree with no stepchildren untouched', () => {
    const plain = p(1, 'Tom', 1950, { children: [p(5, 'Cal', 1975)] });
    expect(withoutStepChildren(plain)).toBe(plain);
  });
});
