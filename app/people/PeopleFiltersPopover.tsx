'use client';

import { useTranslations } from 'next-intl';
import { FilterRow as Row, FiltersPopover, SegmentedControl, SelectField } from '@/app/components/ui';
import type { SexBucket, TriState } from './peopleFilters';

export interface TriRow {
  key: string;
  label: string;
  state: TriState;
  onChange: (next: TriState) => void;
  /** The "yes" and "no" words when they aren't Has and None (Living: Living / Deceased). */
  yes?: string;
  no?: string;
}

const ANY = '__any__';

/** The People list's six filters in the shared Filters popover (#312, option A). */
export function PeopleFiltersPopover({ count, surname, surnames, onSurname, sex, sexes, onSex, tri }: {
  /** Active filters, shown on the button. */
  count: number;
  surname: string | null;
  surnames: [string, number][];
  onSurname: (name: string | null) => void;
  sex: SexBucket | null;
  /** The sex buckets the loaded tree has; with fewer than two the row is left out. */
  sexes: SexBucket[];
  onSex: (sex: SexBucket | null) => void;
  tri: TriRow[];
}) {
  const t = useTranslations('people');
  const sexWord: Record<SexBucket, string> = {
    M: t('filter_opt_male'), F: t('filter_opt_female'), X: t('filter_opt_other'), U: t('filter_opt_unrecorded'),
  };

  return (
    <FiltersPopover count={count}>
      <Row label={t('filter_surname')}>
        <SelectField<string>
          aria-label={t('filter_surname')}
          size="sm"
          value={surname ?? ANY}
          onChange={(v) => onSurname(v === ANY ? null : v)}
          options={[{ value: ANY, label: t('filter_opt_any') }, ...surnames.slice(0, 200).map(([name, n]) => ({ value: name, label: `${name} (${n})` }))]}
        />
      </Row>
      {sexes.length >= 2 && (
        <Row label={t('filter_sex')}>
          <SegmentedControl
            aria-label={t('filter_sex')}
            value={sex ?? ANY}
            onChange={(v) => onSex(v === ANY ? null : (v as SexBucket))}
            options={[{ v: ANY, l: t('filter_opt_any') }, ...sexes.map((s) => ({ v: s, l: sexWord[s] }))]}
          />
        </Row>
      )}
      {tri.map((r) => (
        <Row key={r.key} label={r.label}>
          <SegmentedControl
            aria-label={r.label}
            value={r.state}
            onChange={(v) => r.onChange(v as TriState)}
            options={[
              { v: 'off', l: t('filter_opt_any') },
              { v: 'yes', l: r.yes ?? t('filter_opt_has') },
              { v: 'no', l: r.no ?? t('filter_opt_none') },
            ]}
          />
        </Row>
      ))}
    </FiltersPopover>
  );
}
