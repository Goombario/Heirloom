import { describe, it, expect } from 'vitest';
import { countsAsStepChild, type GuardMarriage } from '@/lib/tree/stepChildGuard';

// The stepchild timing guard (#366, ADR 0058). Invented marriages of Bea's: to
// Ned in 1888, to Tom in 1898 (divorced 1910), to Uri in 1912.
const ned: GuardMarriage = { id: 1, marriageDate: '1888' };
const tom: GuardMarriage = { id: 2, marriageDate: '1898', endDate: '1910' };
const uri: GuardMarriage = { id: 3, marriageDate: '1912' };
const all = [ned, tom, uri];

describe('countsAsStepChild', () => {
  it('counts a child born before or during the marriage', () => {
    expect(countsAsStepChild('1890', tom, all)).toBe(true);
    expect(countsAsStepChild('1904-05-01', tom, all)).toBe(true);
  });

  it('leaves out a child born after a recorded divorce', () => {
    expect(countsAsStepChild('1911', tom, [ned, tom])).toBe(false);
  });

  it("leaves out a child born after the spouse's later marriage began, even with no divorce recorded", () => {
    const open: GuardMarriage = { id: 2, marriageDate: '1898' };
    expect(countsAsStepChild('1913', open, [ned, open, uri])).toBe(false);
    // Ned's marriage came first, so it never ends Tom's.
    expect(countsAsStepChild('1899', open, [ned, open, uri])).toBe(true);
  });

  it('counts an undated child, and a date that overlaps the end', () => {
    expect(countsAsStepChild(null, tom, all)).toBe(true);
    expect(countsAsStepChild('1910', tom, all)).toBe(true);
    expect(countsAsStepChild('ABT 1912', tom, all)).toBe(true);
    expect(countsAsStepChild('(after the war)', tom, all)).toBe(true);
  });

  it('counts every child when the marriage dates are unknown', () => {
    const undated: GuardMarriage = { id: 2, marriageDate: null };
    expect(countsAsStepChild('1950', undated, [ned, undated, uri])).toBe(true);
  });
});
