'use client';

import { useEffect, useState } from 'react';
import { getDataClient } from '@/lib/data';
import type { FanPersonFacts } from '@/lib/data/types';
import { FAN_RESEARCH_COLOURS, type FanColour } from '@/lib/tree/fan';
import { summariseChecks, type FanCheckSummary } from '@/lib/tree/fan-views';

export interface FanFactsState {
  facts: Map<number, FanPersonFacts> | null;
  checks: Map<number, FanCheckSummary> | null;
  error: boolean;
}

const isResearch = (c: FanColour) => (FAN_RESEARCH_COLOURS as readonly string[]).includes(c);

/**
 * The fan chart's research lookup (#394): fetched only while a research view is on,
 * again when the tree or `version` (bumped after edits) changes. Data checks are
 * fetched only for Research helps.
 */
export function useFanFacts(colour: FanColour, treeId: number | null | undefined, version: unknown): FanFactsState {
  const [state, setState] = useState<FanFactsState>({ facts: null, checks: null, error: false });
  const wantFacts = isResearch(colour);
  const wantChecks = colour === 'research';

  useEffect(() => {
    if (!wantFacts) return;
    let live = true;
    (async () => {
      try {
        const client = await getDataClient();
        const { people } = await client.tree.getFanFacts(treeId);
        if (live) setState((s) => ({ ...s, facts: new Map(people.map((p) => [p.id, p])), error: false }));
      } catch {
        if (live) setState((s) => ({ ...s, error: true }));
      }
    })();
    return () => { live = false; };
  }, [wantFacts, treeId, version]);

  useEffect(() => {
    if (!wantChecks) return;
    let live = true;
    (async () => {
      try {
        const client = await getDataClient();
        const { problems } = await client.dataChecks.list(treeId);
        if (live) setState((s) => ({ ...s, checks: summariseChecks(problems) }));
      } catch {
        // Without the checks the view still shows cases and missing parents.
        if (live) setState((s) => ({ ...s, checks: new Map() }));
      }
    })();
    return () => { live = false; };
  }, [wantChecks, treeId, version]);

  return state;
}
