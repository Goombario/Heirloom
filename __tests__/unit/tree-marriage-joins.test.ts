import { describe, test, expect } from 'vitest';
import { computeStandardLayout } from '@/lib/tree/layout/standardLayout';
import { computeColumnLayout } from '@/lib/tree/layout/columnEngine';
import {
  PERSON_CARD_WIDTH, PERSON_CARD_HEIGHT, BAR_CARD_WIDTH, BAR_CARD_HEIGHT, MARRIAGE_JOIN_SIZE, SPOUSE_LANE_STEP,
} from '@/lib/tree/geometry';
import type { TreeNode, Spouse, FlowNode, FlowEdge } from '@/app/components/tree/types';

// #304 option A: with separate cards, a marriage's children drop from the gap
// before that partner, on that marriage's own line, not from one parent's card.

const p = (id: number, extra: Partial<TreeNode> = {}): TreeNode =>
  ({ id, name: `P${id}`, photoMediaId: null, spouses: [], birthYear: 1800 + id, ...extra });
const sp = (id: number, hasChildren = true): Spouse => ({ id, name: `S${id}`, photoMediaId: null, hasChildren });
const find = (nodes: FlowNode[], id: string) => {
  const n = nodes.find((m) => m.id === id);
  if (!n) throw new Error(`no node ${id}: ${nodes.map((m) => m.id).join(', ')}`);
  return n;
};
const lineTo = (edges: FlowEdge[], target: string) => {
  const e = edges.find((m) => m.target === target && m.type !== 'spouse');
  if (!e) throw new Error(`no parent line to ${target}`);
  return e;
};
const centre = (n: FlowNode) => ({ x: n.position.x + MARRIAGE_JOIN_SIZE / 2, y: n.position.y + MARRIAGE_JOIN_SIZE / 2 });

// Per Holm married Karin (two children); a third child has no known mother.
const onePartner = p(1, {
  spouses: [sp(2)],
  children: [p(3, { otherParentId: 2 }), p(4, { otherParentId: 2 }), p(5)],
});
// Per Holm married Karin (two children), then Sofia (one child).
const twoPartners = p(1, {
  spouses: [sp(2), sp(3)],
  children: [p(4, { otherParentId: 2 }), p(5, { otherParentId: 2 }), p(6, { otherParentId: 3 })],
});

describe('one partner, vertical', () => {
  const out = computeStandardLayout(onePartner, 'descendants', 'vertical');
  const me = find(out.nodes, 'person-1');
  const karin = find(out.nodes, 'person-2-spouse0-of1');
  const join = find(out.nodes, 'person-1-join1');

  test('the join sits midway between the two parents, on the marriage line', () => {
    expect(join.type).toBe('marriageJoin');
    expect(join.data.marriageJoin).toBe(true);
    expect(join.data.joinOf).toEqual([1, 2]);
    const c = centre(join);
    expect(c.x).toBeCloseTo((me.position.x + PERSON_CARD_WIDTH + karin.position.x) / 2, 5);
    expect(c.y).toBeCloseTo(me.position.y + PERSON_CARD_HEIGHT / 2, 5);
    expect(c.x).toBeGreaterThan(me.position.x + PERSON_CARD_WIDTH);
    expect(c.x).toBeLessThan(karin.position.x);
  });

  test("the marriage's children drop from the join", () => {
    expect(lineTo(out.edges, 'person-3').source).toBe('person-1-join1');
    expect(lineTo(out.edges, 'person-4').source).toBe('person-1-join1');
    expect(lineTo(out.edges, 'person-3').sourceHandle).toBe('bottom');
  });

  test('the line knows how deep in the row it starts, so its bus runs below the cards', () => {
    expect((lineTo(out.edges, 'person-3').data as { joinDepth: number }).joinDepth).toBe(PERSON_CARD_HEIGHT / 2);
    expect(lineTo(out.edges, 'person-5').data?.joinDepth).toBeUndefined();
  });

  test('a child with one known parent keeps the line from that parent', () => {
    expect(lineTo(out.edges, 'person-5').source).toBe('person-1');
  });

  test('cards do not move', () => {
    const before = computeStandardLayout({ ...onePartner, children: onePartner.children!.map((c) => ({ ...c, otherParentId: undefined })) }, 'descendants', 'vertical');
    const cards = (nodes: FlowNode[]) => nodes.filter((n) => n.type !== 'marriageJoin').map((n) => [n.id, n.position]);
    expect(cards(out.nodes)).toEqual(cards(before.nodes));
  });
});

describe('two partners, vertical', () => {
  const out = computeStandardLayout(twoPartners, 'descendants', 'vertical');
  const me = find(out.nodes, 'person-1');
  const karin = find(out.nodes, 'person-2-spouse0-of1');
  const sofia = find(out.nodes, 'person-3-spouse1-of1');
  const j1 = find(out.nodes, 'person-1-join1');
  const j2 = find(out.nodes, 'person-1-join2');

  test("each marriage drops from the gap just before that partner, on its own lane", () => {
    expect(centre(j1).x).toBeCloseTo((me.position.x + PERSON_CARD_WIDTH + karin.position.x) / 2, 5);
    expect(centre(j2).x).toBeCloseTo((karin.position.x + PERSON_CARD_WIDTH + sofia.position.x) / 2, 5);
    const mid = me.position.y + PERSON_CARD_HEIGHT / 2;
    expect(centre(j1).y).toBeCloseTo(mid - SPOUSE_LANE_STEP / 2, 5);
    expect(centre(j2).y).toBeCloseTo(mid + SPOUSE_LANE_STEP / 2, 5);
    // Each line's depth reaches the row's bottom edge from its own lane.
    const depth = (t: string) => (lineTo(out.edges, t).data as { joinDepth: number }).joinDepth;
    expect(centre(j1).y + depth('person-4')).toBeCloseTo(me.position.y + PERSON_CARD_HEIGHT, 5);
    expect(centre(j2).y + depth('person-6')).toBeCloseTo(me.position.y + PERSON_CARD_HEIGHT, 5);
  });

  test('children follow their own marriage, and keep branch colours', () => {
    const a = lineTo(out.edges, 'person-4');
    const b = lineTo(out.edges, 'person-6');
    expect(a.source).toBe('person-1-join1');
    expect(lineTo(out.edges, 'person-5').source).toBe('person-1-join1');
    expect(b.source).toBe('person-1-join2');
    expect(a.type).toBe('branch');
    expect((b.data as { shapeIndex: number }).shapeIndex).toBe(1);
    expect(a.style?.stroke).not.toBe(b.style?.stroke);
  });

  test('a partner without a child here gets no join', () => {
    const t = p(1, { spouses: [sp(2), sp(3, false)], children: [p(4, { otherParentId: 2 })] });
    const o = computeStandardLayout(t, 'descendants', 'vertical');
    expect(o.nodes.filter((n) => n.type === 'marriageJoin').map((n) => n.id)).toEqual(['person-1-join1']);
  });
});

describe('horizontal', () => {
  const out = computeStandardLayout(twoPartners, 'descendants', 'horizontal');
  const me = find(out.nodes, 'person-1');
  const karin = find(out.nodes, 'person-2-spouse0-of1');
  const sofia = find(out.nodes, 'person-3-spouse1-of1');

  test('the line leaves the marriage link in the gap between the stacked bars', () => {
    const j1 = centre(find(out.nodes, 'person-1-join1'));
    const j2 = centre(find(out.nodes, 'person-1-join2'));
    expect(j1.y).toBeCloseTo((me.position.y + BAR_CARD_HEIGHT + karin.position.y) / 2, 5);
    expect(j2.y).toBeCloseTo((karin.position.y + BAR_CARD_HEIGHT + sofia.position.y) / 2, 5);
    const mid = me.position.x + BAR_CARD_WIDTH / 2;
    expect(j1.x).toBeCloseTo(mid - SPOUSE_LANE_STEP / 2, 5);
    expect(j2.x).toBeCloseTo(mid + SPOUSE_LANE_STEP / 2, 5);
    const e = lineTo(out.edges, 'person-6');
    expect(e.source).toBe('person-1-join2');
    expect(e.sourceHandle).toBe('right');
  });
});

describe('mirrored (paternal focus side)', () => {
  const out = computeColumnLayout(onePartner, { mirrorX: true });
  test('the join still sits in the gap before the partner', () => {
    const me = find(out.nodes, 'person-1');
    const karin = find(out.nodes, 'person-2-spouse0-of1');
    const c = centre(find(out.nodes, 'person-1-join1'));
    expect(karin.position.x).toBeGreaterThan(me.position.x);
    expect(c.x).toBeCloseTo((me.position.x + PERSON_CARD_WIDTH + karin.position.x) / 2, 5);
    expect(lineTo(out.edges, 'person-3').source).toBe('person-1-join1');
  });
});

describe('views that keep their lines', () => {
  test('ancestors draw no marriage joins', () => {
    const anc = p(1, { children: [p(2, { spouses: [sp(3)], children: [p(4)] })] });
    const out = computeStandardLayout(anc, 'ancestors', 'vertical');
    expect(out.nodes.some((n) => n.type === 'marriageJoin')).toBe(false);
  });

  test('a repeat child still drops from its marriage join', () => {
    const t = p(1, { spouses: [sp(2)], children: [p(3, { otherParentId: 2, children: [p(9)] }), p(3, { otherParentId: 2, repeat: true })] });
    const out = computeStandardLayout(t, 'descendants', 'vertical');
    const lines = out.edges.filter((e) => e.target.startsWith('person-3') && e.type !== 'spouse');
    expect(lines.length).toBe(2);
    expect(lines.every((e) => e.source === 'person-1-join1')).toBe(true);
  });
});

describe('a child with one known parent (#309 fix A)', () => {
  test('beside one marriage: dashed, from the parent, no branch shape', () => {
    const out = computeStandardLayout(onePartner, 'descendants', 'vertical');
    const e = lineTo(out.edges, 'person-5');
    expect(e.source).toBe('person-1');
    expect(e.style?.strokeDasharray).toBe('6,4');
    expect(e.data?.oneParent).toBe(true);
    expect(e.data?.shapeIndex).toBeUndefined();
    expect(lineTo(out.edges, 'person-3').style?.strokeDasharray).toBeUndefined();
  });

  test('beside two marriages: dashed, from the parent, not the first marriage\'s shape', () => {
    const t = p(1, { spouses: [sp(2), sp(3)], children: [p(4, { otherParentId: 2 }), p(5, { otherParentId: 3 }), p(6)] });
    const out = computeStandardLayout(t, 'descendants', 'vertical');
    const e = lineTo(out.edges, 'person-6');
    expect(e.source).toBe('person-1');
    expect(e.style?.strokeDasharray).toBe('6,4');
    expect(e.style?.stroke).toBe('var(--color-tree-edge)');
    expect(e.data?.shapeIndex).toBeUndefined();
    expect((lineTo(out.edges, 'person-4').data as { shapeIndex: number }).shapeIndex).toBe(0);
    // Drawn first, so the marriages' solid lines paint over it on the shared bus.
    expect(out.edges.indexOf(e)).toBeLessThan(out.edges.indexOf(lineTo(out.edges, 'person-4')));
  });

  test('a lone parent keeps solid lines', () => {
    const out = computeStandardLayout(p(1, { children: [p(2)] }), 'descendants', 'vertical');
    expect(lineTo(out.edges, 'person-2').style?.strokeDasharray).toBeUndefined();
  });
});
