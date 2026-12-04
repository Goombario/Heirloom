import { resolveTreeScope } from '@/lib/db/queries/trees';
import { getFanFacts } from '@/lib/db/queries/people';
import { getOpenCaseSubjects } from '@/lib/db/queries/cases';
import { getPlaceParents } from '@/lib/db/queries/places';
import { birthCountry } from '@/lib/tree/fan-views';
import type { FanFacts } from '@/lib/data/types';

export interface GetFanFactsParams {
    requestedTreeId: number | null;
    requestedOwnerId: number | null;
    currentUserId: number;
}

/** A place's gazetteer chain, root first, the place included; bounded against a ParentId cycle. */
function chainOf(id: number, places: Map<number, { Name: string; ParentId: number | null }>): string[] {
    const chain: string[] = [];
    let at: number | null = id;
    for (let depth = 0; at != null && depth < 12; depth++) {
        const place = places.get(at);
        if (!place) break;
        chain.unshift(place.Name);
        at = place.ParentId;
    }
    return chain;
}

/**
 * The fan chart's colour views (#394): each person's birth country, sourcing,
 * photo and note counts, whether any parents are recorded, and the open cases
 * about them. Read-only; any member who can see the tree can read it.
 */
export async function getFanFactsService(params: GetFanFactsParams): Promise<FanFacts> {
    const scope = await resolveTreeScope({ treeId: params.requestedTreeId, ownerId: params.requestedOwnerId }, params.currentUserId);
    const [rows, cases, placeRows] = await Promise.all([
        getFanFacts(scope.treeId),
        getOpenCaseSubjects(scope.treeId),
        getPlaceParents(scope.treeId),
    ]);
    const places = new Map(placeRows.map((p) => [p.Id, p]));
    const casesBy = new Map<number, Array<{ id: number; title: string }>>();
    for (const c of cases) {
        const list = casesBy.get(c.PersonId) ?? [];
        list.push({ id: c.CaseId, title: c.Title });
        casesBy.set(c.PersonId, list);
    }
    return {
        people: rows.map((r) => ({
            id: r.Id,
            country: r.BirthPlace ? birthCountry(r.BirthPlace, r.BirthPlaceId != null ? chainOf(r.BirthPlaceId, places) : []) : null,
            birthPlace: r.BirthPlace,
            totalFacts: Number(r.TotalFacts),
            sourcedFacts: Number(r.SourcedFacts),
            photos: Number(r.Photos),
            notes: Number(r.Notes),
            noParents: !!r.NoParents,
            openCases: casesBy.get(r.Id) ?? [],
        })),
    };
}
