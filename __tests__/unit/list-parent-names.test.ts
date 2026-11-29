import { describe, it, expect } from 'vitest';
import { listParentNames, hasNamedParent } from '@/lib/utils/names';

// The People list sends each parent's first and last name split (#7); the pickers
// that want one string per parent join them here.
describe('listParentNames', () => {
  it('joins first and last name per parent', () => {
    expect(listParentNames({ FatherFirstName: 'Per', FatherLastName: 'Holm', MotherFirstName: 'Karin', MotherLastName: 'Berg' }))
      .toEqual({ father: 'Per Holm', mother: 'Karin Berg' });
  });

  it('keeps a lone first or last name', () => {
    expect(listParentNames({ FatherFirstName: 'Per', MotherLastName: 'Berg' })).toEqual({ father: 'Per', mother: 'Berg' });
  });

  it('is null for a missing or unnamed parent', () => {
    expect(listParentNames({})).toEqual({ father: null, mother: null });
    expect(listParentNames({ FatherFirstName: '  ', FatherLastName: null })).toEqual({ father: null, mother: null });
  });

  it('hasNamedParent says whether either parent has a name', () => {
    expect(hasNamedParent({})).toBe(false);
    expect(hasNamedParent({ MotherFirstName: 'Karin' })).toBe(true);
  });
});
