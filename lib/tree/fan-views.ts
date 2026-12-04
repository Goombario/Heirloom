/**
 * The fan chart's research colour views (#394): Birth country, Sourcing, Photos,
 * Notes and Research helps. Each recolours the same rings from a per-tree lookup
 * (`FanFacts`) fetched when one of these views is chosen. Pure: no React, no DB.
 *
 * Every view has a key, and the tip and person panel state the value, so colour is
 * never the only cue. Symbols on the segments (the Research helps marks and the
 * photo and note counts) show only in colourblind mode.
 */
import { canonicalCountryName } from '@/lib/research/places';
import type { FanPersonFacts } from '@/lib/data/types';
import { DIED_YOUNG_MAX_AGE, type DataCheckKind } from '@/lib/data-checks/rules';

export type FanResearchView = 'country' | 'sourcing' | 'photos' | 'notes' | 'research';

/** How many countries get their own colour; the rest share Other. */
const FAN_COUNTRY_COLOURS = 5;

/** A segment's bucket in the current view: the key row it counts under. */
export type FanBucket =
  | { view: 'country'; key: number | 'other' | 'none' }
  | { view: 'sourcing' | 'photos' | 'notes'; key: 0 | 1 | 2 | 3 }
  | { view: 'research'; key: FanResearchKind | 'none' };

export type FanResearchKind = 'problem' | 'look' | 'case' | 'parents';

/** In priority order: a person in two categories shows the first. */
const FAN_RESEARCH_KINDS: readonly FanResearchKind[] = ['problem', 'look', 'case', 'parents'];

const lastPart = (name: string) => name.split(',').map((p) => p.trim()).filter(Boolean).pop() ?? '';

/**
 * The country a birth place is in. The last comma part when it names a known
 * country, else the nearest gazetteer parent that does (so "Maidstone, Kent" filed
 * under England is England), else the last part of a multi-part place as written
 * ("Stockholm, Sweden"), else the gazetteer root's last part. A lone name with no
 * parent ("Kingston") names no country. `ancestry` is the place's chain, root first,
 * the place included.
 */
export function birthCountry(text: string, ancestry: readonly string[] = []): string | null {
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last) return null;
  const known = canonicalCountryName(last);
  if (known) return known;
  for (let i = ancestry.length - 2; i >= 0; i--) {
    const filed = canonicalCountryName(lastPart(ancestry[i]));
    if (filed) return filed;
  }
  if (parts.length >= 2) return last;
  return ancestry.length > 1 ? lastPart(ancestry[0]) || null : null;
}

/** The countries with their own colour: the most common among `people`, ties by name. */
export function topCountries(people: Iterable<FanPersonFacts | undefined>): string[] {
  const counts = new Map<string, number>();
  for (const p of people) if (p?.country) counts.set(p.country, (counts.get(p.country) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, FAN_COUNTRY_COLOURS)
    .map(([c]) => c);
}

/** 0 nothing sourced (or no facts), 1 some, 2 half or more, 3 every fact. Same counts as the SourcingMeter. */
export function sourcingStep(f: Pick<FanPersonFacts, 'sourcedFacts' | 'totalFacts'>): 0 | 1 | 2 | 3 {
  if (f.totalFacts <= 0 || f.sourcedFacts <= 0) return 0;
  if (f.sourcedFacts >= f.totalFacts) return 3;
  return f.sourcedFacts / f.totalFacts >= 0.5 ? 2 : 1;
}

/** 0 none, 1 one, 2 two to four, 3 five or more. */
export function countStep(n: number): 0 | 1 | 2 | 3 {
  if (n <= 0) return 0;
  if (n === 1) return 1;
  return n < 5 ? 2 : 3;
}

/** One open data-check entry, with the threshold an unlikely rule was checked against. */
export interface FanCheckEntry { id: string; rule: string; kind: DataCheckKind; threshold: number | null }

/** The ICU arguments a rule name may use ("Mother over {threshold}"), as the Data checks page passes them. */
export const ruleNameArgs = (e: Pick<FanCheckEntry, 'threshold'>) => ({ threshold: e.threshold ?? 0, age: DIED_YOUNG_MAX_AGE });

/** A person's open data-check problems, by kind (confirmed ones are left out by the caller). */
export interface FanCheckSummary {
  kinds: Set<DataCheckKind>;
  /** The open entries, for the tip and the panel's links. */
  entries: FanCheckEntry[];
}

/** The categories a person falls in, most serious first. */
export function researchKinds(f: FanPersonFacts | undefined, checks: FanCheckSummary | undefined): FanResearchKind[] {
  const out: FanResearchKind[] = [];
  if (checks?.kinds.has('impossible')) out.push('problem');
  if (checks && (checks.kinds.has('unlikely') || checks.kinds.has('unreadable'))) out.push('look');
  if (f && f.openCases.length > 0) out.push('case');
  if (f?.noParents) out.push('parents');
  return out;
}

/** The bucket a person falls in for a view; undefined facts (not loaded yet) count as nothing. */
export function fanBucket(
  view: FanResearchView,
  f: FanPersonFacts | undefined,
  ctx: { countries: readonly string[]; checks?: FanCheckSummary },
): FanBucket {
  switch (view) {
    case 'country': {
      if (!f?.country) return { view, key: 'none' };
      const i = ctx.countries.indexOf(f.country);
      return { view, key: i >= 0 ? i : 'other' };
    }
    case 'sourcing': return { view, key: f ? sourcingStep(f) : 0 };
    case 'photos': return { view, key: countStep(f?.photos ?? 0) };
    case 'notes': return { view, key: countStep(f?.notes ?? 0) };
    case 'research': return { view, key: researchKinds(f, ctx.checks)[0] ?? 'none' };
  }
}

/** A bucket as a string, for key rows and highlighting. */
export const bucketId = (b: FanBucket): string => `${b.view}:${b.key}`;

/**
 * The CSS fill for a bucket, or null for a plain (card) segment: only the empty
 * bucket (no country, no category, step 0) is plain. Country keys are indexes, so
 * country 0 is the most common country, not the empty bucket. Tokens live in globals.css.
 */
export function bucketFill(b: FanBucket): string | null {
  if (b.key === 'none' || (b.key === 0 && b.view !== 'country')) return null;
  switch (b.view) {
    case 'country': return `var(--fan-country-${b.key})`;
    case 'sourcing': return `var(--fan-sourcing-${b.key})`;
    case 'photos':
    case 'notes': return `var(--fan-count-${b.key})`;
    case 'research': return `var(--fan-research-${b.key})`;
  }
}

/** The key's rows for a view, in display order, each with its bucket. */
export function keyBuckets(view: FanResearchView, countries: readonly string[]): FanBucket[] {
  switch (view) {
    case 'country': return [...countries.map((_, i) => ({ view, key: i }) as FanBucket), { view, key: 'other' }, { view, key: 'none' }];
    case 'sourcing':
    case 'photos':
    case 'notes': return ([3, 2, 1, 0] as const).map((key) => ({ view, key }));
    case 'research': return [...FAN_RESEARCH_KINDS.map((key) => ({ view, key }) as FanBucket), { view, key: 'none' }];
  }
}

/** Open (unconfirmed) data-check problems grouped by the person they're listed under. */
export function summariseChecks(problems: ReadonlyArray<FanCheckEntry & { personId: number; confirmation: unknown }>): Map<number, FanCheckSummary> {
  const out = new Map<number, FanCheckSummary>();
  for (const p of problems) {
    if (p.confirmation) continue;
    const s = out.get(p.personId) ?? { kinds: new Set<DataCheckKind>(), entries: [] };
    s.kinds.add(p.kind);
    s.entries.push({ id: p.id, rule: p.rule, kind: p.kind, threshold: p.threshold });
    out.set(p.personId, s);
  }
  return out;
}
