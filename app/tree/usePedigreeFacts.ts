'use client';

import { useEffect, useState } from 'react';
import { getDataClient } from '@/lib/data';
import type { PedigreeMarriage, PedigreePersonFacts } from '@/lib/data/types';

export interface PedigreeFactsLookup {
  people: Map<number, PedigreePersonFacts>;
  /** By the couple's two ids, lower first (`marriageKey`). */
  marriages: Map<string, PedigreeMarriage>;
}

export const marriageKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * The pedigree chart's dates and places (#410): fetched while the pedigree is on
 * or a printed pedigree is being made, again when the tree or `version` (bumped
 * after edits) changes. Null until it arrives; the boxes show years meanwhile.
 */
export function usePedigreeFacts(on: boolean, treeId: number | null | undefined, version: unknown): PedigreeFactsLookup | null {
  const [state, setState] = useState<{ treeId: number | null | undefined; facts: PedigreeFactsLookup } | null>(null);

  useEffect(() => {
    if (!on) return;
    let live = true;
    (async () => {
      try {
        const client = await getDataClient();
        const { people, marriages } = await client.tree.getPedigreeFacts(treeId);
        if (!live) return;
        const byCouple = new Map<string, PedigreeMarriage>();
        // A couple with two families (married twice) shows the first.
        for (const m of marriages) if (!byCouple.has(marriageKey(...m.partners))) byCouple.set(marriageKey(...m.partners), m);
        setState({ treeId, facts: { people: new Map(people.map((p) => [p.id, p])), marriages: byCouple } });
      } catch {
        // Without the facts the boxes still show names and years.
      }
    })();
    return () => { live = false; };
  }, [on, treeId, version]);

  return state && state.treeId === treeId ? state.facts : null;
}
