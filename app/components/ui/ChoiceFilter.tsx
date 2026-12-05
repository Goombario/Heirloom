'use client';

import { useTranslations } from 'next-intl';
import { FilterChip } from './FilterChip';
import { FilterRow, FiltersPopover } from './FiltersPopover';
import { SelectField } from './Select';

/**
 * A one-choice filter as the tables' Filters button rather than a row of chips: the
 * choices sit in the `FiltersPopover`, each with its count, and the toolbar shows the
 * picked one as a dismissible chip. `all` is the unfiltered choice; it is never a chip.
 */
export function ChoiceFilter<V extends string>({ label, value, all, options, onChange, size, align }: {
  /** The filter's row label in the popover. */
  label: string;
  value: V;
  /** The choice that filters nothing. */
  all: V;
  /** Every choice, `all` included, in display order. */
  options: { value: V; label: string; count?: number | null }[];
  onChange: (value: V) => void;
  size?: 'sm' | 'md';
  align?: 'start' | 'end';
}) {
  const tCommon = useTranslations('common');
  const active = value === all ? null : options.find((o) => o.value === value) ?? null;
  return (
    <>
      <FiltersPopover count={active ? 1 : 0} size={size} align={align}>
        <FilterRow label={label}>
          <SelectField<V>
            aria-label={label}
            size="sm"
            value={value}
            onChange={onChange}
            options={options.map((o) => ({ value: o.value, label: o.count == null ? o.label : `${o.label} (${o.count})` }))}
          />
        </FilterRow>
      </FiltersPopover>
      {active && (
        <FilterChip
          label={active.label}
          count={active.count}
          active
          dismissible
          dismissLabel={tCommon('clear_filter_named', { name: active.label })}
          onClick={() => onChange(all)}
          onDismiss={() => onChange(all)}
        />
      )}
    </>
  );
}
