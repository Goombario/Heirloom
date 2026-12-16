import { describe, it, expect } from 'vitest';
import type { Spouse, TreeNode } from '@/app/components/tree/types';
import { ahnentafel, ahnenGeneration, register, roman } from '@/lib/reports/numbering';

// Invented families for the printed reports (#482).
const p = (id: number, name: string, sex: 'M' | 'F', extra: Partial<TreeNode> = {}): TreeNode => ({ id, name, sex, photoMediaId: null, spouses: [], ...extra });
const sp = (id: number, name: string): Spouse => ({ id, name, photoMediaId: null, hasChildren: true });

describe('ahnentafel', () => {
  // Clara, her parents (mother listed first), her father's parents, and the
  // father's father's father, who is also the mother's father (pedigree collapse).
  const tom = p(8, 'Tom Holt', 'M');
  const gf = p(4, 'Sam Holt', 'M', { children: [tom] });
  const gm = p(5, 'Eva Lind', 'F');
  const father = p(2, 'Peter Holt', 'M', { children: [gm, gf] });
  const mother = p(3, 'Lena Holt', 'F', { children: [p(8, 'Tom Holt', 'M', { repeat: true })] });
  const clara = p(1, 'Clara Holt', 'F', { children: [mother, father] });

  it('numbers father 2n and mother 2n + 1, whatever order the tree lists them', () => {
    const list = ahnentafel(clara, 4);
    expect(list.map((e) => [e.n, e.node.id])).toEqual([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 8], [8, 8]]);
    expect(list.map((e) => e.generation)).toEqual([1, 2, 2, 3, 3, 3, 4]);
  });

  it('points a person reached twice at their first number', () => {
    const list = ahnentafel(clara, 4);
    expect(list.find((e) => e.n === 8)?.repeatOf).toBe(6);
    expect(list.find((e) => e.n === 6)?.repeatOf).toBeUndefined();
  });

  it('stops at the generations asked for, counting the start person', () => {
    expect(ahnentafel(clara, 2).map((e) => e.n)).toEqual([1, 2, 3]);
    expect(ahnentafel(clara, 1).map((e) => e.n)).toEqual([1]);
  });

  it('carries a non-birth link', () => {
    const adopted = p(1, 'Ann', 'F', { children: [p(2, 'Bo', 'M', { parentLink: 'Adoption' })] });
    expect(ahnentafel(adopted, 3)[1].link).toBe('Adoption');
  });

  it('counts generations from the number', () => {
    expect([1, 2, 3, 4, 7, 8, 15, 16].map(ahnenGeneration)).toEqual([1, 2, 2, 3, 3, 4, 4, 5]);
  });
});

describe('register (NGSQ)', () => {
  // Aster and Briar have Flint (who has two children with Ivy) and Garnet; Aster
  // also has a stepchild and a child with an unknown partner.
  const ivy = sp(20, 'Ivy');
  const flint = p(3, 'Flint', 'M', {
    birthYear: 1916, otherParentId: 2, spouses: [ivy],
    children: [p(6, 'Ash', 'M', { birthYear: 1940, otherParentId: 20 }), p(7, 'Bay', 'F', { birthYear: 1942, otherParentId: 20, childLink: 'Adoption' })],
  });
  const garnet = p(4, 'Garnet', 'F', { birthYear: 1917, otherParentId: 2 });
  const aster = p(1, 'Aster', 'M', {
    spouses: [sp(2, 'Briar')],
    children: [garnet, flint, p(5, 'Rue', 'F', { birthYear: 1930 }), p(9, 'Step', 'M', { step: true, otherParentId: 2 })],
  });

  it('numbers children in the order they are listed and carries on those with children', () => {
    const entries = register(aster, 3);
    expect(entries.map((e) => [e.n, e.node.id])).toEqual([[1, 1], [2, 3]]);
    const first = entries[0];
    expect(first.families.map((f) => f.spouse?.id ?? null)).toEqual([2, null]);
    expect(first.families[0].children.map((c) => [c.n, c.roman, c.node.id, c.continued])).toEqual([[2, 'i', 3, true], [3, 'ii', 4, false]]);
    expect(first.families[1].children.map((c) => [c.n, c.roman, c.node.id])).toEqual([[4, 'i', 5]]);
    expect(entries[1].families[0].children.map((c) => [c.n, c.node.id, c.link])).toEqual([[5, 6, undefined], [6, 7, 'Adoption']]);
    expect(entries[1].line.map((n) => n.id)).toEqual([1]);
  });

  it('leaves out stepchildren', () => {
    const ids = register(aster, 3).flatMap((e) => e.families.flatMap((f) => f.children.map((c) => c.node.id)));
    expect(ids).not.toContain(9);
  });

  it('does not carry on past the generations asked for', () => {
    const entries = register(aster, 2);
    expect(entries).toHaveLength(1);
    expect(entries[0].families[0].children[0].continued).toBe(false);
    expect(register(aster, 1)[0].families.flatMap((f) => f.children)).toEqual([]);
  });

  it('writes roman numerals', () => {
    expect([1, 2, 4, 9, 14, 40].map(roman)).toEqual(['i', 'ii', 'iv', 'ix', 'xiv', 'xl']);
  });
});
