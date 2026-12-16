import { describe, it, expect } from 'vitest';
import { findSourceDuplicates, sourceDuplicateReason, sourceTitleKey } from '@/lib/library/source-duplicates';
import { mapRelationships, partnersCompatible, partnersExact, planSlots } from '@/lib/merge/family-slots';

describe('likely duplicate sources (#489)', () => {
  const s = (Id: number, Title: string | null, Author: string | null = null) => ({ Id, Title, Author });

  it('folds titles', () => {
    expect(sourceTitleKey('The Times: Births & Deaths')).toBe('times births and deaths');
    expect(sourceTitleKey('Église Saint-Jean')).toBe('eglise saint jean');
  });

  it('pairs the same title unless the authors differ', () => {
    expect(sourceDuplicateReason(s(1, 'Parish register'), s(2, 'parish register.', 'Church of England'))).toBe('title');
    expect(sourceDuplicateReason(s(1, 'Parish register', 'St John'), s(2, 'Parish register', 'St Mary'))).toBeNull();
  });

  it('pairs the same author and year when one title holds the other', () => {
    const gro = 'General Register Office';
    expect(sourceDuplicateReason(s(1, '1881 England Census', gro), s(2, '1881 England, Wales & Scotland Census', gro))).toBe('authorYear');
    expect(sourceDuplicateReason(s(1, '1881 England Census', gro), s(2, '1891 England Census', gro))).toBeNull();
    expect(sourceDuplicateReason(s(1, '1881 England Census', gro), s(2, '1881 Marriage index', gro))).toBeNull();
    expect(sourceDuplicateReason(s(1, '1881 England Census'), s(2, '1881 England, Wales Census'))).toBeNull();
  });

  it('groups pairs that share a source', () => {
    const groups = findSourceDuplicates([s(1, 'Census'), s(2, 'The Census'), s(3, 'census.'), s(4, 'Other')]);
    expect(groups).toEqual([{ reason: 'title', ids: [1, 2, 3] }]);
  });
});

describe('family partner slots (#489)', () => {
  const p = (partner1: number | null, partner2: number | null) => ({ partner1, partner2 });

  it('accepts the same partners or one place empty, never two different people', () => {
    expect(partnersCompatible(p(1, 2), p(2, 1))).toBe(true);
    expect(partnersCompatible(p(1, null), p(1, 2))).toBe(true);
    expect(partnersCompatible(p(1, 2), p(null, 1))).toBe(true);
    expect(partnersCompatible(p(1, 2), p(1, 3))).toBe(false);
    expect(partnersCompatible(p(1, null), p(2, null))).toBe(false);
    expect(partnersCompatible(p(null, null), p(1, 2))).toBe(false);
    expect(partnersExact(p(1, 2), p(2, 1))).toBe(true);
    expect(partnersExact(p(1, null), p(1, 2))).toBe(false);
  });

  it('maps swapped slots and fills the empty place', () => {
    expect(planSlots(p(1, 2), p(2, 1))).toEqual({ result: p(1, 2), fill: null, map: { partner1: 'partner2', partner2: 'partner1' } });
    expect(planSlots(p(null, 1), p(1, 2))).toEqual({ result: p(2, 1), fill: { slot: 'partner1', personId: 2, from: 'partner2' }, map: { partner1: 'partner2', partner2: 'partner1' } });
    expect(planSlots(p(1, 2), p(1, null)).map).toEqual({ partner1: 'partner1', partner2: 'partner2' });
    expect(mapRelationships({ partner1: 'Step', partner2: 'Birth' }, { partner1: 'partner2', partner2: 'partner1' })).toEqual({ partner1: 'Birth', partner2: 'Step' });
  });
});
