import { describe, it, expect } from 'vitest';
import { descendantLinkMark, summarizeDescendants, type DescendantsTreeNode } from '@/app/people/view/derive';

// #471: the descendants drawer's header line and link marks.

const life = (birth: string | null) => ({ birth, death: null, deceased: false });
const n = (id: number, birth: string | null, children: DescendantsTreeNode[] = [], extra: Partial<DescendantsTreeNode> = {}): DescendantsTreeNode =>
  ({ id, name: `P${id}`, lifespan: life(birth), children, ...extra });

describe('summarizeDescendants', () => {
  it('counts descendants, generations and the birth-year range, not the root', () => {
    const root = n(1, '1894', [n(2, '1919', [n(4, 'Abt 1942', [n(6, '1966')])]), n(3, '1921'), n(5, null)]);
    expect(summarizeDescendants(root, 5)).toEqual({ count: 5, generations: 3, firstYear: 1919, lastYear: 1966 });
  });

  it('stops at the generation cap', () => {
    const root = n(1, null, [n(2, '1900', [n(3, '1930', [n(4, '1960')])])]);
    expect(summarizeDescendants(root, 2)).toEqual({ count: 2, generations: 2, firstYear: 1900, lastYear: 1930 });
  });

  it('counts a person reached twice once and survives a loop back to the root', () => {
    const shared = n(9, '1950');
    const root = n(1, null, [n(2, '1920', [shared]), n(3, '1922', [shared])]);
    root.children![0].children!.push(root);
    expect(summarizeDescendants(root, 5).count).toBe(3);
  });

  it('has no years or generations when there are no descendants', () => {
    expect(summarizeDescendants(n(1, '1900'), 5)).toEqual({ count: 0, generations: 0, firstYear: null, lastYear: null });
  });
});

describe('descendantLinkMark', () => {
  it('names a link that is not by birth', () => {
    expect(descendantLinkMark(n(1, null, [], { childLink: 'Adoption' }))).toBe('Adoption');
    expect(descendantLinkMark(n(1, null, [], { step: true }))).toBe('Step');
    expect(descendantLinkMark(n(1, null))).toBeNull();
  });
});
