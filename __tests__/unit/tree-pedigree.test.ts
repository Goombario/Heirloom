import { describe, it, expect } from 'vitest';
import type { TreeNode } from '@/app/components/tree/types';
import { fitPedigreeBox, layoutPedigree, outerAncestors, pedigreeFrame, pedigreeGenerationLimit, pedigreeSheets, PED_COMPACT_H_LINK, PED_FULL_H } from '@/lib/tree/pedigree';

// Invented family for the pedigree (#410): Clara, her parents, three of four
// grandparents, and great-grandparents on the father's father's line only.
const p = (id: number, name: string, sex: 'M' | 'F', extra: Partial<TreeNode> = {}): TreeNode => ({ id, name, sex, photoMediaId: null, spouses: [], ...extra });

const ggf = p(8, 'Tom Holt', 'M', { children: [p(16, 'Old Holt', 'M')] });
const ggm = p(9, 'Ann Ray', 'F');
const gf = p(4, 'Sam Holt', 'M', { children: [ggm, ggf] });
const gm = p(5, 'Eva Lind', 'F');
const mgm = p(7, 'Rose Avery', 'F', { parentLink: 'Adoption' });
const father = p(2, 'Peter Holt', 'M', { children: [gf, gm] });
const mother = p(3, 'Lena Avery', 'F', { children: [mgm] });
const clara = p(1, 'Clara Holt', 'F', { children: [mother, father] });

describe('layoutPedigree', () => {
  it('places father above mother and numbers by ahnentafel', () => {
    const l = layoutPedigree(clara, { generations: 3, boxes: 'full', gaps: false });
    expect(l.boxes.map((b) => [b.n, b.person?.id])).toEqual([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [7, 7]]);
    const y = (n: number) => { const b = l.boxes.find((x) => x.n === n)!; return b.y + b.h / 2; };
    expect(y(2)).toBeLessThan(y(1));
    expect(y(3)).toBeGreaterThan(y(1));
    expect(y(4)).toBeLessThan(y(5));
  });

  it('draws the outer column compact and the inner columns full', () => {
    const l = layoutPedigree(clara, { generations: 3, boxes: 'full', gaps: false });
    expect(l.boxes.find((b) => b.n === 1)).toMatchObject({ compact: false, h: PED_FULL_H });
    expect(l.boxes.find((b) => b.n === 4)?.compact).toBe(true);
    expect(layoutPedigree(clara, { generations: 3, boxes: 'years', gaps: false }).boxes.every((b) => b.compact)).toBe(true);
  });

  it('marks a non-birth parent with its link, a taller compact box and a dashed edge', () => {
    const l = layoutPedigree(clara, { generations: 3, boxes: 'full', gaps: false });
    const rose = l.boxes.find((b) => b.n === 7)!;
    expect(rose).toMatchObject({ link: 'Adoption', h: PED_COMPACT_H_LINK });
    expect(l.edges.filter((e) => e.dashed)).toHaveLength(1);
  });

  it('adds empty places for unknown parents only with gaps, one column out', () => {
    const without = layoutPedigree(clara, { generations: 3, boxes: 'full', gaps: false });
    const withGaps = layoutPedigree(clara, { generations: 3, boxes: 'full', gaps: true });
    expect(without.boxes.some((b) => !b.person)).toBe(false);
    const empty = withGaps.boxes.filter((b) => !b.person);
    expect(empty.map((b) => [b.n, b.childId, b.slot])).toEqual([[6, 3, 0]]);
  });

  it('flags the outer column where the line goes on', () => {
    const l = layoutPedigree(clara, { generations: 3, boxes: 'full', gaps: false });
    expect(l.boxes.filter((b) => b.more).map((b) => b.n)).toEqual([4]);
  });

  it('keeps every place in the layout, so a deeper chart is taller', () => {
    const three = layoutPedigree(clara, { generations: 3, boxes: 'years', gaps: false });
    const five = layoutPedigree(clara, { generations: 5, boxes: 'years', gaps: false });
    expect(five.bounds.height).toBeGreaterThan(three.bounds.height * 3);
  });
});

describe('pedigreeSheets', () => {
  it('lists the outer people whose line goes on', () => {
    expect(outerAncestors(clara, 3).map((o) => [o.n, o.person.id])).toEqual([[4, 4]]);
  });

  it('starts a continuation chart for each and records where it picks up', () => {
    const { sheets, truncated } = pedigreeSheets(clara, 3, { continuation: true });
    expect(truncated).toBe(false);
    expect(sheets.map((s) => s.root.id)).toEqual([1, 4]);
    expect(sheets[1].from).toEqual({ sheet: 1, n: 4 });
    expect([...sheets[0].next]).toEqual([[4, 2]]);
  });

  it('makes one chart without continuation, and stops at the cap', () => {
    expect(pedigreeSheets(clara, 3, { continuation: false }).sheets).toHaveLength(1);
    const capped = pedigreeSheets(clara, 2, { continuation: true, max: 2 });
    expect(capped.sheets).toHaveLength(2);
    expect(capped.truncated).toBe(true);
  });
});

describe('pedigreeFrame', () => {
  it('holds a full chart of that many generations', () => {
    const full = (g: number): TreeNode => g === 0 ? p(1, 'x', 'M') : p(1, 'x', 'M', { children: [full(g - 1), { ...full(g - 1), sex: 'F' }] });
    const l = layoutPedigree(full(3), { generations: 4, boxes: 'full', gaps: false });
    const f = pedigreeFrame(4, 'full');
    expect(f.x).toBeLessThanOrEqual(l.bounds.x);
    expect(f.y).toBeLessThanOrEqual(l.bounds.y);
    expect(f.x + f.width).toBeGreaterThanOrEqual(l.bounds.x + l.bounds.width);
    expect(f.y + f.height).toBeGreaterThanOrEqual(l.bounds.y + l.bounds.height);
  });
});

describe('pedigreeGenerationLimit', () => {
  it('stops at the furthest known generation, one more with empty places, within 3 to 7', () => {
    // Clara, parents, grandparents, Tom and Ann, then Old Holt: five generations.
    expect(pedigreeGenerationLimit(clara, { gaps: false })).toBe(5);
    expect(pedigreeGenerationLimit(clara, { gaps: true })).toBe(6);
    expect(pedigreeGenerationLimit(p(50, 'Solo', 'F'), { gaps: false })).toBe(3);
    let deep = p(100, 'G0', 'M');
    for (let i = 1; i < 10; i++) deep = p(100 + i, `G${i}`, 'M', { children: [deep] });
    expect(pedigreeGenerationLimit(deep, { gaps: false })).toBe(7);
  });
});

describe('fitPedigreeBox', () => {
  const sizes = { nameSize: 12.5, nameRoom: 150, lineSize: 10.5, lineRoom: 190 };
  const longName = 'Maximiliana Wilhelmina Fitzgerald-Montgomery';

  it('leaves a box that fits alone', () => {
    const fit = fitPedigreeBox({ y: 100, h: PED_FULL_H, room: 120 }, { name: 'Ann Ray', lines: ['b. 1850'], link: null }, sizes);
    expect(fit).toEqual({ name: ['Ann Ray'], lines: [['b. 1850']], y: 100, h: PED_FULL_H });
  });

  it('puts a long name and fact on two lines, growing the box about its centre within its room', () => {
    const fact = 'b. 12 March 1850 · Saint-Jean-sur-Richelieu, Québec, Canada';
    const fit = fitPedigreeBox({ y: 100, h: PED_FULL_H, room: 120 }, { name: longName, lines: [fact, 'm. 1870', 'd. 1901'], link: null }, sizes);
    expect(fit.name).toHaveLength(2);
    expect(fit.lines[0]).toHaveLength(2);
    expect(fit.h).toBeGreaterThan(PED_FULL_H);
    expect(fit.h).toBeLessThanOrEqual(120);
    expect(fit.y + fit.h / 2).toBe(100 + PED_FULL_H / 2);
  });

  it('keeps one line where the box has no room to grow', () => {
    const fit = fitPedigreeBox({ y: 0, h: 46, room: 46 }, { name: longName, lines: ['1850–1901'], link: null }, sizes);
    expect(fit.name).toHaveLength(1);
    expect(fit.name[0].endsWith('…')).toBe(true);
    expect(fit.h).toBe(46);
    // The outer column's room (58) takes a second name line but no more.
    const outer = fitPedigreeBox({ y: 0, h: 46, room: 58 }, { name: longName, lines: ['1850–1901'], link: null }, sizes);
    expect(outer.name).toHaveLength(2);
    expect(outer.h).toBe(58);
  });
});

