import type { Person, PersonWithRelations } from '@/lib/db/schema';
import { sortableYear } from '@/lib/date-utils';
import {
    childFamilyOptions, gapParentPlan, linkPlan, siblingFamilyOptions,
    type FamilyRole, type LinkStep,
} from '@/app/people/view/mobile/familyLinks';

/*
 * Adding a relative from a tree card (#336): which family the new relative joins,
 * and the writes that link them. Pure; the finder labels the choices.
 */

/** One family the relative can join. `alone` is "No other parent". */
export interface RelativeFamily {
    key: string;
    familyId: number | null;
    /** Child: this person's own slot in the family. */
    slot?: 'Partner1Id' | 'Partner2Id';
    /** The family's other people: a child's other parent, a sibling's parents. */
    others: Person[];
    kind: 'with' | 'alone';
}

/**
 * The family choices for a role, and the one picked first. Only a child or a
 * sibling can join one of several families; a parent fills the free slot the
 * empty parent slots use (#305), and a partner always makes a new family.
 * A child's choice starts on the latest marriage, else the last one stored.
 */
export function relativeFamilies(role: FamilyRole, person: PersonWithRelations): { options: RelativeFamily[]; initial: string | null } {
    if (role === 'child') {
        const fams = childFamilyOptions(person);
        const withPartner: RelativeFamily[] = fams.filter((f) => f.partner).map((f) => ({
            key: `f${f.familyId}`, familyId: f.familyId, slot: f.slot, others: [f.partner!], kind: 'with',
        }));
        const own = fams.find((f) => !f.partner);
        const alone: RelativeFamily = own
            ? { key: `f${own.familyId}`, familyId: own.familyId, slot: own.slot, others: [], kind: 'alone' }
            : { key: 'alone', familyId: null, others: [], kind: 'alone' };
        let latest: RelativeFamily | null = null;
        let latestYear = -Infinity;
        fams.forEach((f) => {
            if (!f.partner) return;
            const y = sortableYear(f.marriageDate) ?? -Infinity;
            if (y >= latestYear) { latestYear = y; latest = withPartner.find((w) => w.familyId === f.familyId)!; }
        });
        return { options: [...withPartner, alone], initial: (latest as RelativeFamily | null)?.key ?? alone.key };
    }
    if (role === 'sibling') {
        const options: RelativeFamily[] = siblingFamilyOptions(person).map((f) => ({
            key: `f${f.familyId}`, familyId: f.familyId, others: f.parents, kind: 'with',
        }));
        return { options, initial: options[0]?.key ?? null };
    }
    return { options: [], initial: null };
}

/** The writes that link the picked person to `person` as their `role`. */
export function relativePlan(role: FamilyRole, person: PersonWithRelations, family: RelativeFamily | null): LinkStep[] {
    switch (role) {
        case 'parent':
            return gapParentPlan(person, 0);
        case 'partner':
            return linkPlan('partner', person.Id, { familyId: null });
        case 'child':
            return linkPlan('child', person.Id, { familyId: family?.familyId ?? null, slot: family?.slot, childType: 'Birth' });
        case 'sibling':
            return linkPlan('sibling', person.Id, { familyId: family?.familyId ?? null });
    }
}
