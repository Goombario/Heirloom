import { describe, it, expect } from 'vitest';
import { filterTreePeople, bestModeFor, keepModeFor, findDrawnPerson } from '@/app/tree/tree-page-helpers';

// Characterization tests — lock the tree search + best-mode logic before extracting it.

const people = [
  { id: 1, name: 'Ada Lovelace', allNames: 'Augusta Byron' },
  { id: 2, name: 'Charles Babbage', allNames: null },
  { id: 3, name: 'Grace Hopper' },
];

describe('filterTreePeople', () => {
  it('returns everyone for an empty/whitespace query', () => {
    expect(filterTreePeople(people, '').length).toBe(3);
    expect(filterTreePeople(people, '   ').length).toBe(3);
  });
  it('matches all tokens (AND) across name + allNames, case-insensitively', () => {
    expect(filterTreePeople(people, 'ada').map(p => p.id)).toEqual([1]);
    expect(filterTreePeople(people, 'augusta byron').map(p => p.id)).toEqual([1]);
    expect(filterTreePeople(people, 'grace HOPPER').map(p => p.id)).toEqual([3]);
  });
  it('returns nothing when a token is absent', () => {
    expect(filterTreePeople(people, 'ada zzz')).toEqual([]);
  });
});

describe('bestModeFor', () => {
  it('chooses focus when both directions exist', () => {
    expect(bestModeFor({ hasAncestors: true, hasDescendants: true })).toBe('focus');
  });
  it('chooses focus for a leaf — ancestors but no descendants', () => {
    expect(bestModeFor({ hasAncestors: true, hasDescendants: false })).toBe('focus');
  });
  it('chooses descendants when there are no ancestors to focus around', () => {
    expect(bestModeFor({ hasAncestors: false, hasDescendants: true })).toBe('descendants');
  });
  it('defaults to descendants when neither exists or info is missing', () => {
    expect(bestModeFor({ hasAncestors: false, hasDescendants: false })).toBe('descendants');
    expect(bestModeFor(undefined)).toBe('descendants');
  });
});

describe('keepModeFor (#308)', () => {
    const both = { hasAncestors: true, hasDescendants: true };
    it('keeps the current view when the person can fill it', () => {
        expect(keepModeFor('ancestors', both)).toBe('ancestors');
        expect(keepModeFor('descendants', both)).toBe('descendants');
        expect(keepModeFor('focus', both)).toBe('focus');
    });
    it('falls back to the best view when they cannot', () => {
        expect(keepModeFor('ancestors', { hasAncestors: false, hasDescendants: true })).toBe('descendants');
        expect(keepModeFor('descendants', { hasAncestors: true, hasDescendants: false })).toBe('focus');
        expect(keepModeFor('focus', { hasAncestors: false, hasDescendants: true })).toBe('descendants');
        expect(keepModeFor('ancestors', undefined)).toBe('descendants');
    });
});

// #257: focus view's `tree` is only the paternal chain; the menu looks in every drawn tree.
describe('findDrawnPerson', () => {
  const p = (id: number, extra: object = {}) => ({ id, name: `P${id}`, photoMediaId: null, spouses: [], ...extra });
  const left = p(1, { children: [p(2)] });
  const center = p(2, { spouses: [p(3)], children: [p(4), p(5, { children: [p(6)] })] });
  const ancestors = p(4, { siblings: [{ ...p(7), connectingParentId: 2 }] });

  it('finds the focus person, a sibling and a sibling’s child in the centre tree', () => {
    for (const id of [4, 5, 6, 3]) expect(findDrawnPerson([left, center], id)?.name).toBe(`P${id}`);
    expect(findDrawnPerson([left], 5)).toBeNull();
  });

  it('finds ancestor-mode siblings and skips missing trees', () => {
    expect(findDrawnPerson([null, undefined, ancestors], 7)?.name).toBe('P7');
  });
});
