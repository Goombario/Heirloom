import { describe, it, expect } from 'vitest';
import type { PersonWithRelations } from '@/lib/db/schema';
import { gapParentPlan } from '@/app/people/view/mobile/familyLinks';

// #305: an empty pedigree slot adds that parent with the links made for you.
const family = (Id: number, Partner1Id: number | null, Partner2Id: number | null) => ({
    family: { Id, Partner1Id, Partner2Id },
    father: Partner1Id != null ? { Id: Partner1Id, FirstName: 'Erik' } : null,
    mother: Partner2Id != null ? { Id: Partner2Id, FirstName: 'Anna' } : null,
});
const child = (parents: ReturnType<typeof family>[]) => ({ Id: 7, parents }) as unknown as PersonWithRelations;

describe('gapParentPlan', () => {
    it('joins the family whose other parent is known, in the free slot', () => {
        expect(gapParentPlan(child([family(3, 1, null)]), 1)).toEqual([{ kind: 'set-partner', familyId: 3, slot: 'Partner2Id' }]);
        expect(gapParentPlan(child([family(3, null, 2)]), 0)).toEqual([{ kind: 'set-partner', familyId: 3, slot: 'Partner1Id' }]);
    });

    it('fills a family with no partners on the slot\'s side', () => {
        expect(gapParentPlan(child([family(4, null, null)]), 1)).toEqual([{ kind: 'set-partner', familyId: 4, slot: 'Partner2Id' }]);
    });

    it('makes a new family with the child when there is none to join', () => {
        expect(gapParentPlan(child([]), 0)).toEqual([
            { kind: 'create-family', partners: ['picked', null] },
            { kind: 'add-child', familyId: 'new', child: 7, type: 'Birth' },
        ]);
        expect(gapParentPlan(child([family(5, 1, 2)]), 1)).toEqual([
            { kind: 'create-family', partners: [null, 'picked'] },
            { kind: 'add-child', familyId: 'new', child: 7, type: 'Birth' },
        ]);
    });
});
