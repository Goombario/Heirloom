import { describe, it, expect } from 'vitest';
import type { TreeNode } from '@/app/components/tree/types';
import {
  centreNameLines, fanParents, labelArc, splitName, fanSweep, fitText, labelMode, labelPlacement, layoutFan, lineOf, lineTint, ringRadii, segmentPath, fanBounds,
} from '@/lib/tree/fan';

// Invented family for the fan chart (#376).
const p = (id: number, name: string, sex: string | null, children?: TreeNode[], extra: Partial<TreeNode> = {}): TreeNode => ({
  id, name, sex, photoMediaId: null, spouses: [], children, ...extra,
});

describe('fanParents', () => {
  it('keeps the record order, but a woman listed before a man goes second (as Even)', () => {
    const walter = p(2, 'Walter Holt', 'M');
    const june = p(3, 'June Avery', 'F');
    expect(fanParents(p(1, 'Clara', 'F', [walter, june])).map((x) => x?.id)).toEqual([2, 3]);
    expect(fanParents(p(1, 'Clara', 'F', [june, walter])).map((x) => x?.id)).toEqual([2, 3]);
  });

  it('keeps the record order when it can’t tell (two women, unknown sex)', () => {
    const a = p(2, 'Ann', 'F');
    const b = p(3, 'Bea', 'F');
    expect(fanParents(p(1, 'Kid', null, [a, b])).map((x) => x?.id)).toEqual([2, 3]);
    const x = p(4, 'X', null);
    const y = p(5, 'Y', null);
    expect(fanParents(p(1, 'Kid', null, [y, x])).map((n) => n?.id)).toEqual([5, 4]);
  });

  it('puts a lone parent second only when she is a woman', () => {
    expect(fanParents(p(1, 'Kid', null, [p(3, 'June', 'F')])).map((x) => x?.id)).toEqual([undefined, 3]);
    expect(fanParents(p(1, 'Kid', null, [p(2, 'Sam', null)])).map((x) => x?.id)).toEqual([2, undefined]);
  });

  it('picks the birth family when there are two parent families', () => {
    const lou = p(10, 'Lou', 'M', undefined, { parentFamily: 0, parentLink: 'Adoption' });
    const may = p(11, 'May', 'F', undefined, { parentFamily: 0, parentLink: 'Adoption' });
    const abe = p(12, 'Abe', 'M', undefined, { parentFamily: 1 });
    const ida = p(13, 'Ida', 'F', undefined, { parentFamily: 1 });
    expect(fanParents(p(1, 'Tom', 'M', [lou, may, abe, ida])).map((x) => x?.id)).toEqual([12, 13]);
  });

  it('takes the first family listed when none is by birth', () => {
    const lou = p(10, 'Lou', 'M', undefined, { parentFamily: 0, parentLink: 'Adoption' });
    const ned = p(12, 'Ned', 'M', undefined, { parentFamily: 1, parentLink: 'Foster' });
    expect(fanParents(p(1, 'Tom', 'M', [ned, lou])).map((x) => x?.id)).toEqual([10, null].map((v) => v ?? undefined));
  });
});

describe('layoutFan', () => {
  const tree = p(1, 'Clara Holt', 'F', [
    p(2, 'Walter Holt', 'M', [p(4, 'Ernest Holt', 'M'), p(5, 'Mae Lindqvist', 'F', [p(10, 'Nils', 'M')])]),
    p(3, 'June Avery', 'F'),
  ]);

  it('numbers slots the Ahnentafel way and stops at the generation limit', () => {
    const fan = layoutFan(tree, { generations: 3, shape: 'half', gaps: false });
    expect(fan.slots.map((s) => [s.n, s.person?.id])).toEqual([[1, 1], [2, 2], [4, 4], [5, 5], [3, 3]]);
    expect(fan.radius).toBe(ringRadii(3)[3]);
  });

  it('splits each ring evenly across the half fan, 15° past the horizontal each side', () => {
    expect(fanSweep('half')).toEqual({ start: 180, sweep: 180 });
    expect(fanSweep('half', 240)).toEqual({ start: 150, sweep: 240 });
    expect(fanSweep('half', 400)).toEqual({ start: 135, sweep: 270 });
    expect(fanSweep('half', 90)).toEqual({ start: 180, sweep: 180 });
    const fan = layoutFan(tree, { generations: 3, shape: 'half', gaps: false, halfSweep: 210 });
    const byN = new Map(fan.slots.map((s) => [s.n, s]));
    expect([byN.get(2)!.a0, byN.get(2)!.a1]).toEqual([165, 270]);
    expect([byN.get(3)!.a0, byN.get(3)!.a1]).toEqual([270, 375]);
    expect([byN.get(5)!.a0, byN.get(5)!.a1]).toEqual([217.5, 270]);
  });

  it('puts the first parent’s side on the left half of the full circle', () => {
    const fan = layoutFan(tree, { generations: 2, shape: 'full', gaps: false });
    const father = fan.slots.find((s) => s.n === 2)!;
    expect([father.a0, father.a1]).toEqual([90, 270]);
    expect(fanSweep('full')).toEqual({ start: 90, sweep: 360 });
  });

  it('draws empty slots one ring out only with gaps on, and never behind a repeat', () => {
    const withGaps = layoutFan(tree, { generations: 4, shape: 'half', gaps: true });
    const empty = withGaps.slots.filter((s) => !s.person).map((s) => [s.n, s.childId, s.slot]);
    // Ernest (4) has no parents: 8 and 9. Mae (5) lacks her second parent: 11. June (3): 6 and 7.
    expect(empty).toEqual([[8, 4, 0], [9, 4, 1], [11, 5, 1], [6, 3, 0], [7, 3, 1]]);
    expect(layoutFan(tree, { generations: 4, shape: 'half', gaps: false }).slots.every((s) => s.person)).toBe(true);
    const repeat = p(1, 'Kid', null, [p(2, 'Rep', 'M', undefined, { repeat: true })]);
    expect(layoutFan(repeat, { generations: 3, shape: 'half', gaps: true }).slots.filter((s) => !s.person).map((s) => s.n)).toEqual([3]);
  });

  it('carries a non-birth link onto the parent’s slot', () => {
    const t2 = p(1, 'Tom', 'M', [p(2, 'Lou', 'M', undefined, { parentLink: 'Adoption' })]);
    expect(layoutFan(t2, { generations: 2, shape: 'half', gaps: false }).slots[1].link).toBe('Adoption');
  });
});

describe('fan helpers', () => {
  it('chooses words by room: along the ring, outward, given name, then none', () => {
    expect(labelMode(120, 74)).toBe('along');
    expect(labelMode(60, 96)).toBe('outward');
    expect(labelMode(20, 70)).toBe('given');
    expect(labelMode(8, 60)).toBe('none');
  });

  it('gives each grandparent line its own colour, lighter outward', () => {
    expect([lineOf(1), lineOf(3), lineOf(4), lineOf(7), lineOf(9), lineOf(31)]).toEqual([null, null, 0, 3, 0, 3]);
    expect(lineTint({ line: null, generation: 1 })).toBeNull();
    expect(lineTint({ line: 1, generation: 2 })!.opacity).toBeGreaterThan(lineTint({ line: 1, generation: 4 })!.opacity);
  });

  it('keeps labels the right way up', () => {
    // Top of the half circle: along the ring, no turn.
    expect(labelPlacement({ a0: 260, a1: 280, r0: 100, r1: 150, label: 'along', flip: false }).rotate).toBe(0);
    // Left end of the half circle, reading outward: turned to read left to right.
    expect(labelPlacement({ a0: 180, a1: 190, r0: 100, r1: 150, label: 'outward', flip: false }).rotate).toBe(5);
    // Bottom of the full circle, along the ring: not upside down.
    expect(labelPlacement({ a0: 80, a1: 100, r0: 100, r1: 150, label: 'along', flip: true }).rotate).toBe(0);
    // The half fan's overhang just below the horizontal reads like the segment above it.
    expect(labelPlacement({ a0: 165, a1: 175, r0: 100, r1: 150, label: 'along', flip: false }).rotate).toBe(260);
  });

  it('turns words along the ring at the horizontal in the full circle, and never in the half fan', () => {
    const deep = (shape: 'half' | 'full', halfSweep?: number) => {
      let id = 0;
      const mk = (g: number): TreeNode => p(++id, 'Ann Lee', 'M', g > 0 ? [mk(g - 1), mk(g - 1)] : undefined);
      return layoutFan(mk(6), { generations: 6, shape, gaps: false, halfSweep });
    };
    for (const s of deep('full').slots) {
      const norm = (((s.a0 + s.a1) / 2) % 360 + 360) % 360;
      expect(s.flip).toBe(norm > 0 && norm < 180);
    }
    expect(deep('half', 270).slots.some((s) => s.flip)).toBe(false);
  });

  it('bends inner-ring words along the arc in reading direction', () => {
    // Upper half: left to right (clockwise), the first line outermost.
    expect(labelArc({ a0: 180, a1: 270, r0: 84, r1: 158, flip: false }, -6.5)).toBe('M-127.5,0 A127.5,127.5 0 0 1 0,-127.5');
    // Lower half of the full circle: right to left (anticlockwise), the first line innermost.
    expect(labelArc({ a0: 45, a1: 135, r0: 84, r1: 158, flip: true }, -6.5)).toBe('M-81,81 A114.5,114.5 0 0 0 81,81');
  });

  it('cuts text to fit with an ellipsis', () => {
    expect(fitText('Ann', 100, 10)).toBe('Ann');
    expect(fitText('Bartholomew Featherstonehaugh', 60, 10)).toBe('Bartholomew'.slice(0, 9) + '…');
    expect(fitText('Ann', 4, 10)).toBe('');
  });

  it('draws segments and the middle disc as closed paths', () => {
    expect(segmentPath(0, 72, 180, 360)).toMatch(/^M0,0 L-72,0 A72,72 0 0 1 72,0 Z$/);
    expect(segmentPath(72, 146, 180, 270)).toMatch(/Z$/);
    expect(segmentPath(0, 72, 90, 450)).toMatch(/^M72,0 A72,72 0 1 1 -72,0/);
  });

  it('splits a name into at most n lines, keeping the longest short', () => {
    expect(splitName('Mary Ann Elizabeth Smith', 3)).toEqual(['Mary Ann', 'Elizabeth', 'Smith']);
    expect(splitName('Ann Lee', 3)).toEqual(['Ann', 'Lee']);
    expect(splitName('Bartholomew', 3)).toEqual(['Bartholomew']);
    expect(splitName('Ann  Lee', 1)).toEqual(['Ann Lee']);
  });

  it('puts the centre name on two lines, split near the middle', () => {
    expect(centreNameLines('Ann Lee', 200, 14)).toEqual(['Ann', 'Lee']);
    expect(centreNameLines('Mary Ann Smith', 200, 14)).toEqual(['Mary Ann', 'Smith']);
    expect(centreNameLines('Margaret Eleanor Featherstonehaugh', 160, 14)).toEqual(['Margaret Eleanor', 'Featherstonehaugh']);
    expect(centreNameLines('Bartholomewfeatherstone', 80, 14)).toEqual([fitText('Bartholomewfeatherstone', 80, 14)]);
  });

  it('bounds the half fan to its top half and the overhang or centre circle', () => {
    // 400 · sin 15° ≈ 103.5, rounded up: lower than the centre circle.
    expect(fanBounds({ radius: 400, core: 100, shape: 'half', sweep: 210 }, 10)).toEqual({ x: -410, y: -410, width: 820, height: 524 });
    // A plain half circle: the centre circle hangs below.
    expect(fanBounds({ radius: 400, core: 100, shape: 'half', sweep: 180 }, 10)).toEqual({ x: -410, y: -410, width: 820, height: 520 });
    expect(fanBounds({ radius: 100, core: 50, shape: 'full', sweep: 360 }, 10)).toEqual({ x: -110, y: -110, width: 220, height: 220 });
  });
});
