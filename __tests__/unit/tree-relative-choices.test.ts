import { describe, it, expect } from 'vitest';
import type { PersonWithRelations } from '@/lib/db/schema';
import { relativeFamilies, relativePlan } from '@/app/tree/relativeChoices';

// #336: adding a relative from a card's menu. Invented family: Erik (7) married
// Greta in 1899 and Anna in 1890; he also has a family of his own with no partner.
const person = (over: Partial<PersonWithRelations>) => ({ Id: 7, FirstName: 'Erik', parents: [], spouses: [], ...over }) as unknown as PersonWithRelations;
const spouse = (Id: number, partner: { Id: number; FirstName: string } | null, MarriageDate: string | null) => ({
    family: { Id, Partner1Id: 7, Partner2Id: partner?.Id ?? null, MarriageDate },
    person: partner,
    children: [],
});
const erik = person({ spouses: [spouse(10, { Id: 2, FirstName: 'Greta' }, '1899'), spouse(11, { Id: 3, FirstName: 'Anna' }, '1890')] as never });

describe('relativeFamilies', () => {
    it("a child's choice lists each marriage and No other parent, starting on the latest marriage", () => {
        const { options, initial } = relativeFamilies('child', erik);
        expect(options.map((o) => [o.familyId, o.kind])).toEqual([[10, 'with'], [11, 'with'], [null, 'alone']]);
        expect(initial).toBe('f10');
    });

    it('No other parent reuses a partnerless family when there is one', () => {
        const p = person({ spouses: [spouse(10, { Id: 2, FirstName: 'Greta' }, null), spouse(12, null, null)] as never });
        const { options, initial } = relativeFamilies('child', p);
        expect(options.find((o) => o.kind === 'alone')?.familyId).toBe(12);
        expect(initial).toBe('f10');
    });

    it('a child of someone with no partner gets no choice to make', () => {
        expect(relativeFamilies('child', person({})).options).toHaveLength(1);
    });

    it('a sibling chooses among the parent families; a parent and a partner have no choice', () => {
        const p = person({ parents: [{ family: { Id: 20, Partner1Id: 1, Partner2Id: null }, father: { Id: 1 }, mother: null }] as never });
        expect(relativeFamilies('sibling', p)).toEqual({ options: [expect.objectContaining({ familyId: 20 })], initial: 'f20' });
        expect(relativeFamilies('parent', p).options).toEqual([]);
        expect(relativeFamilies('partner', p).options).toEqual([]);
    });
});

describe('relativePlan', () => {
    it("adds a child to the chosen marriage, or to a new family of the person's own", () => {
        const [withGreta, , alone] = relativeFamilies('child', erik).options;
        expect(relativePlan('child', erik, withGreta)).toEqual([{ kind: 'add-child', familyId: 10, child: 'picked', type: 'Birth' }]);
        expect(relativePlan('child', erik, alone)).toEqual([
            { kind: 'create-family', partners: [7, null] },
            { kind: 'add-child', familyId: 'new', child: 'picked', type: 'Birth' },
        ]);
    });

    it('a partner makes a new family; a parent fills a free slot as the empty slots do', () => {
        expect(relativePlan('partner', erik, null)).toEqual([{ kind: 'create-family', partners: [7, 'picked'], type: 'Marriage', startDate: null }]);
        const half = person({ parents: [{ family: { Id: 20, Partner1Id: null, Partner2Id: 4 }, father: null, mother: { Id: 4 } }] as never });
        expect(relativePlan('parent', half, null)).toEqual([{ kind: 'set-partner', familyId: 20, slot: 'Partner1Id' }]);
    });
});
