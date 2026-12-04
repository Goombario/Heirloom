import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator } from 'next-intl';
import {
  birthCountry, bucketFill, bucketId, countStep, fanBucket, keyBuckets, researchKinds, ruleNameArgs, sourcingStep, summariseChecks, topCountries,
} from '@/lib/tree/fan-views';
import type { FanPersonFacts } from '@/lib/data/types';

const person = (over: Partial<FanPersonFacts> = {}): FanPersonFacts => ({
  id: 1, country: null, birthPlace: null, totalFacts: 0, sourcedFacts: 0, photos: 0, notes: 0, noParents: false, openCases: [], ...over,
});

describe('birthCountry', () => {
  it('reads a known last part under its usual name', () => {
    expect(birthCountry('Albany, New York, USA')).toBe('United States');
    expect(birthCountry('Kingston, Ontario, Canada')).toBe('Canada');
  });
  it('takes the country from a gazetteer parent when the place names none', () => {
    expect(birthCountry('Maidstone, Kent', ['England', 'Kent', 'Maidstone, Kent'])).toBe('England');
  });
  it('keeps an unknown last part as written', () => {
    expect(birthCountry('Stockholm, Sweden')).toBe('Sweden');
  });
  it('uses the gazetteer root for a one-part place filed under something', () => {
    expect(birthCountry('Uppsala', ['Sweden', 'Uppsala'])).toBe('Sweden');
  });
  it('names no country for a lone place with no parent', () => {
    expect(birthCountry('Kingston')).toBeNull();
    expect(birthCountry('')).toBeNull();
  });
});

describe('steps', () => {
  it('follows the sourcing meter: none, some, half or more, all', () => {
    expect(sourcingStep({ sourcedFacts: 0, totalFacts: 0 })).toBe(0);
    expect(sourcingStep({ sourcedFacts: 0, totalFacts: 4 })).toBe(0);
    expect(sourcingStep({ sourcedFacts: 1, totalFacts: 4 })).toBe(1);
    expect(sourcingStep({ sourcedFacts: 2, totalFacts: 4 })).toBe(2);
    expect(sourcingStep({ sourcedFacts: 4, totalFacts: 4 })).toBe(3);
  });
  it('buckets counts as none, one, two to four, five or more', () => {
    expect([0, 1, 2, 4, 5, 30].map(countStep)).toEqual([0, 1, 2, 2, 3, 3]);
  });
});

describe('topCountries and country buckets', () => {
  const people = [
    person({ id: 1, country: 'Canada' }), person({ id: 2, country: 'Canada' }), person({ id: 3, country: 'Sweden' }),
    person({ id: 4, country: 'England' }), person({ id: 5, country: 'France' }), person({ id: 6, country: 'Ireland' }),
    person({ id: 7, country: 'Wales' }), person({ id: 8 }), undefined,
  ];
  it('keeps the five most common, ties by name', () => {
    expect(topCountries(people)).toEqual(['Canada', 'England', 'France', 'Ireland', 'Sweden']);
  });
  it('puts the rest in Other and no country in None', () => {
    const countries = topCountries(people);
    expect(fanBucket('country', people[0], { countries })).toEqual({ view: 'country', key: 0 });
    expect(fanBucket('country', people[6], { countries })).toEqual({ view: 'country', key: 'other' });
    expect(fanBucket('country', people[7], { countries })).toEqual({ view: 'country', key: 'none' });
    expect(bucketFill({ view: 'country', key: 'none' })).toBeNull();
    expect(bucketFill({ view: 'country', key: 'other' })).toBe('var(--fan-country-other)');
    expect(bucketFill({ view: 'country', key: 0 })).toBe('var(--fan-country-0)');
  });
});

describe('key colours', () => {
  const views = ['country', 'sourcing', 'photos', 'notes', 'research'] as const;
  const countries = ['Canada', 'England', 'France', 'Ireland', 'Sweden'];
  it.each(views)('%s: every row but the empty one has its own fill', (view) => {
    const fills = keyBuckets(view, countries).map(bucketFill);
    expect(fills.at(-1)).toBeNull();
    const coloured = fills.slice(0, -1);
    expect(coloured).not.toContain(null);
    expect(new Set(coloured).size).toBe(coloured.length);
  });

  // The tokens behind those fills must differ from each other and from the card
  // (the empty bucket's colour) in both themes.
  const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');
  const block = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector} \\{([^}]*--fan-country-0[^}]*)\\}`))?.[1] ?? '';
  const card = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector} \\{[^}]*--color-card: (#[0-9A-Fa-f]{6})`))?.[1];
  it.each([[':root', '@theme'], ['html\\.dark', 'html\\.dark']])('%s: fan tokens are distinct within a view and from the card', (selector, cardSelector) => {
    const tokens = new Map([...block(selector).matchAll(/--(fan-[a-z]+)-([a-z0-9]+): (#[0-9A-Fa-f]{6})/g)].map((m) => [`${m[1]}-${m[2]}`, m[3].toUpperCase()]));
    const cardHex = card(cardSelector)?.toUpperCase();
    expect(cardHex).toBeDefined();
    for (const view of views) {
      const prefix = `fan-${view === 'photos' || view === 'notes' ? 'count' : view}`;
      const used = keyBuckets(view, countries).map(bucketFill).filter((f): f is string => f !== null)
        .map((f) => tokens.get(f.slice(6, -1)));
      expect(used, prefix).not.toContain(undefined);
      expect(new Set(used).size, prefix).toBe(used.length);
      expect(used, prefix).not.toContain(cardHex);
    }
  });
});

describe('research helps', () => {
  const checks = summariseChecks([
    { id: 'child_born_after_mother_death:1', rule: 'child_born_after_mother_death', kind: 'impossible', threshold: null, personId: 1, confirmation: null },
    { id: 'mother_too_old:2', rule: 'mother_too_old', kind: 'unlikely', threshold: 50, personId: 2, confirmation: null },
    { id: 'died_too_old:3', rule: 'died_too_old', kind: 'unlikely', threshold: 110, personId: 3, confirmation: { reason: 'checked' } },
  ]);
  it('leaves confirmed problems out', () => {
    expect(checks.has(3)).toBe(false);
    expect(checks.get(1)?.entries).toHaveLength(1);
  });
  it('orders the categories by seriousness, and the bucket takes the first', () => {
    const f = person({ id: 1, openCases: [{ id: 9, title: 'Who were her parents?' }], noParents: true });
    expect(researchKinds(f, checks.get(1))).toEqual(['problem', 'case', 'parents']);
    expect(fanBucket('research', f, { countries: [], checks: checks.get(1) })).toEqual({ view: 'research', key: 'problem' });
    expect(researchKinds(person({ id: 2 }), checks.get(2))).toEqual(['look']);
    expect(fanBucket('research', person(), { countries: [] })).toEqual({ view: 'research', key: 'none' });
  });
});

describe('keyBuckets', () => {
  it('lists the strongest step first and a plain row last', () => {
    expect(keyBuckets('sourcing', []).map(bucketId)).toEqual(['sourcing:3', 'sourcing:2', 'sourcing:1', 'sourcing:0']);
    expect(keyBuckets('country', ['Canada', 'Sweden']).map(bucketId)).toEqual(['country:0', 'country:1', 'country:other', 'country:none']);
    expect(keyBuckets('research', []).map(bucketId)).toEqual(['research:problem', 'research:look', 'research:case', 'research:parents', 'research:none']);
  });
});

describe('rule names in the tip and panel', () => {
  it('keeps an unlikely rule\'s threshold', () => {
    const checks = summariseChecks([{ id: 'mother_too_old:2', rule: 'mother_too_old', kind: 'unlikely', threshold: 50, personId: 2, confirmation: null }]);
    expect(checks.get(2)?.entries[0].threshold).toBe(50);
  });
  it.each(['en', 'fr', 'ru'])('%s: every rule name formats with ruleNameArgs', (locale) => {
    const messages = JSON.parse(readFileSync(join(process.cwd(), `messages/${locale}.json`), 'utf8'));
    const t = createTranslator({ locale, messages, namespace: 'dataChecks', onError: (e) => { throw e; } });
    const names = Object.keys(messages.dataChecks).filter((k) => k.startsWith('rule_'));
    expect(names.length).toBeGreaterThan(0);
    for (const key of names) {
      expect(() => t(key as 'rule_death_before_birth', ruleNameArgs({ threshold: 50 })), key).not.toThrow();
    }
  });
});
