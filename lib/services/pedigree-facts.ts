import { resolveTreeScope } from '@/lib/db/queries/trees';
import { getPedigreeFacts } from '@/lib/db/queries/people';
import { getFamilyMarriages } from '@/lib/db/queries/families';
import type { PedigreeFacts } from '@/lib/data/types';

export interface GetPedigreeFactsParams {
    requestedTreeId: number | null;
    requestedOwnerId: number | null;
    currentUserId: number;
}

/**
 * The pedigree chart's boxes (#410): each person's birth and death date and place,
 * and each couple's marriage. Dates stay as stored; the chart formats them for the
 * reader. Read-only; any member who can see the tree can read it.
 */
export async function getPedigreeFactsService(params: GetPedigreeFactsParams): Promise<PedigreeFacts> {
    const scope = await resolveTreeScope({ treeId: params.requestedTreeId, ownerId: params.requestedOwnerId }, params.currentUserId);
    const [people, marriages] = await Promise.all([getPedigreeFacts(scope.treeId), getFamilyMarriages(scope.treeId)]);
    return {
        people: people.map((r) => ({
            id: r.Id,
            birthDate: r.BirthDate,
            birthPlace: r.BirthPlace,
            deathDate: r.DeathDate,
            deathPlace: r.DeathPlace,
        })),
        marriages: marriages.map((r) => ({
            partners: [r.Partner1Id!, r.Partner2Id!],
            date: r.MarriageDate,
            place: r.MarriagePlace,
        })),
    };
}
