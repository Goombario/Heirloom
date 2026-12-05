import { describe, it, expect } from 'vitest';
import type { Spouse, TreeNode } from '@/app/components/tree/types';
import { HG_CARD_H, HG_CARD_H_LINK, HG_CARD_W, HG_NAME_LH, isDirectChild, layoutHourglass, partnerGroups, pillWidth } from '@/lib/tree/hourglass';

// Invented family for the hourglass (#409): Clara with David (three children) and
// Alan (one shared child), plus a step-son and a foster child who stay off the chart.
const p = (id: number, name: string, extra: Partial<TreeNode> = {}): TreeNode => ({ id, name, photoMediaId: null, spouses: [], ...extra });
const sp = (id: number, name: string, marriageYear?: number): Spouse => ({ id, name, photoMediaId: null, hasChildren: true, marriageYear });

const david = sp(20, 'David Marsh', 1975);
const alan = sp(21, 'Alan Pike', 1994);
const noah = p(40, 'Noah Reid', { birthYear: 2004 });
const ava = p(41, 'Ava Reid', { birthYear: 2007 });
const emma = p(30, 'Emma Marsh', { birthYear: 1976, otherParentId: 20, children: [ava, noah] });
const owen = p(31, 'Owen Marsh', { birthYear: 1979, otherParentId: 20 });
const lucy = p(32, 'Lucy Marsh', { birthYear: 1983, otherParentId: 20, childLink: 'Adoption' });
const ruth = p(33, 'Ruth Pike', { birthYear: 1995, otherParentId: 21 });
const ben = p(34, 'Ben Pike', { birthYear: 1980, otherParentId: 21, step: true });
const kit = p(35, 'Kit Lane', { birthYear: 1990, childLink: 'Foster' });
const clara = p(1, 'Clara Holt', { spouses: [david, alan], children: [ruth, lucy, ben, owen, emma, kit] });
const pillText = (s: Spouse) => `with ${s.name}${s.marriageYear ? ` · m. ${s.marriageYear}` : ''}`;

describe('isDirectChild', () => {
  it('keeps birth and adopted children, drops step, foster and guardian links', () => {
    expect([emma, lucy, ben, kit, p(9, 'G', { childLink: 'Guardian' })].map(isDirectChild)).toEqual([true, true, false, false, false]);
  });
});

describe('partnerGroups', () => {
  it('groups children by partner in partner order, oldest first, leaving step and foster out', () => {
    const groups = partnerGroups(clara);
    expect(groups.map((g) => [g.partner?.name ?? null, g.children.map((c) => c.name.split(' ')[0])])).toEqual([
      ['David Marsh', ['Emma', 'Owen', 'Lucy']],
      ['Alan Pike', ['Ruth']],
    ]);
  });

  it('gives a partner with only step-children no group', () => {
    const solo = p(1, 'Clara', { spouses: [david, alan], children: [emma, ben] });
    expect(partnerGroups(solo).map((g) => g.partner?.id)).toEqual([20]);
  });

  it('puts children with no known other parent last, with no partner', () => {
    const lone = p(50, 'Lone', { birthYear: 2000 });
    const groups = partnerGroups(p(1, 'Clara', { spouses: [david], children: [lone, emma] }));
    expect(groups.map((g) => [g.partner?.id ?? null, g.children.map((c) => c.id)])).toEqual([[20, [30]], [null, [50]]]);
  });
});

describe('layoutHourglass', () => {
  const core = 84;

  it('draws nothing below a person with no direct descendants', () => {
    const out = layoutHourglass(p(1, 'Clara', { children: [ben, kit] }), { generations: 2, core, pillText });
    expect(out).toEqual({ cards: [], pills: [], edges: [], bounds: null });
  });

  it('stops at the generations asked for', () => {
    const one = layoutHourglass(clara, { generations: 1, core, pillText });
    expect(one.cards.map((c) => c.person.id).sort()).toEqual([30, 31, 32, 33]);
    const two = layoutHourglass(clara, { generations: 2, core, pillText });
    expect(two.cards.map((c) => c.person.id).sort()).toEqual([30, 31, 32, 33, 40, 41]);
  });

  it('puts a pill per partner over its children, below the centre circle, centred as a whole', () => {
    const out = layoutHourglass(clara, { generations: 2, core, pillText });
    expect(out.pills.map((x) => x.partner.id)).toEqual([20, 21]);
    for (const pill of out.pills) expect(pill.y).toBeGreaterThan(core);
    const kids = out.cards.filter((c) => c.generation === 1);
    for (const c of kids) expect(c.y).toBeGreaterThan(out.pills[0].y);
    // David's group sits left of Alan's, and the whole row is centred on the centre person.
    expect(out.pills[0].x).toBeLessThan(out.pills[1].x);
    const b = out.bounds!;
    expect(Math.abs(b.x + b.width / 2)).toBeLessThan(1);
  });

  it('marks an adopted child with a taller card and a dashed drop, nothing else dashed', () => {
    const out = layoutHourglass(clara, { generations: 1, core, pillText });
    const lucyCard = out.cards.find((c) => c.person.id === 32)!;
    expect(lucyCard.adopted).toBe(true);
    expect(lucyCard.h).toBe(HG_CARD_H_LINK);
    expect(out.cards.find((c) => c.person.id === 30)!.h).toBe(HG_CARD_H);
    const dashed = out.edges.filter((e) => e.dashed);
    expect(dashed).toHaveLength(1);
    expect(dashed[0].d).toContain(`M${Math.round(lucyCard.x * 10) / 10},`);
  });

  it('puts a name too long for one line on two, and grows the card a line', () => {
    const long = p(60, 'Maximiliana Wilhelmina Fitzgerald-Montgomery', { birthYear: 2001 });
    const out = layoutHourglass(p(1, 'Clara', { children: [long, p(61, 'Ann Lee', { birthYear: 2003 })] }), { generations: 1, core, pillText });
    const longCard = out.cards.find((c) => c.person.id === 60)!;
    const short = out.cards.find((c) => c.person.id === 61)!;
    expect(short.nameLines).toEqual(['Ann Lee']);
    expect(short.h).toBe(HG_CARD_H);
    expect(longCard.nameLines).toHaveLength(2);
    expect(longCard.h).toBe(HG_CARD_H + HG_NAME_LH);
  });

  it('never overlaps two cards in a row', () => {
    const out = layoutHourglass(clara, { generations: 2, core, pillText });
    for (const gen of [1, 2]) {
      const row = out.cards.filter((c) => c.generation === gen).sort((a, b) => a.x - b.x);
      for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeGreaterThanOrEqual(HG_CARD_W);
    }
  });

  it('hangs one-parent children straight from the centre person when there are no pills', () => {
    const lone = p(50, 'Lone', { birthYear: 2000 });
    const out = layoutHourglass(p(1, 'Clara', { children: [lone] }), { generations: 1, core, pillText });
    expect(out.pills).toEqual([]);
    expect(out.edges[0].d.startsWith(`M0,${core}`)).toBe(true);
  });

  it('sizes a pill for its words, within limits', () => {
    expect(pillWidth('with Al')).toBe(96);
    expect(pillWidth('x'.repeat(200))).toBe(240);
  });
});
