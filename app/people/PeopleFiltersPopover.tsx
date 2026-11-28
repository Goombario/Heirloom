'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SlidersHorizontal } from '@/lib/icons';
import { Button, SegmentedControl, SelectField, cx } from '@/app/components/ui';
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

/**
 * The People list's Filters button (#312, option A): the six filters live in a
 * popover beside the search box, one row each, and apply as they are picked.
 * The toolbar then shows only the active filters, as chips.
 */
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
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element;
      // The surname list portals to <body>; a pick there is inside the popover.
      if (wrapRef.current?.contains(target) || target.closest?.('[role="listbox"]')) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const close = () => { setOpen(false); buttonRef.current?.focus(); };
  const sexWord: Record<SexBucket, string> = {
    M: t('filter_opt_male'), F: t('filter_opt_female'), X: t('filter_opt_other'), U: t('filter_opt_unrecorded'),
  };

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <Button
        ref={buttonRef}
        variant="outline"
        size="md"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        icon={<SlidersHorizontal className="w-4 h-4" aria-hidden="true" />}
        onClick={() => setOpen((o) => !o)}
      >
        {t('filters_button')}
        {count > 0 && (
          <span className="ml-1 text-xs font-semibold leading-none bg-segment-on text-on-segment rounded-full px-1.5 py-[3px]"
            aria-label={t('filters_active', { count })}>{count}</span>
        )}
      </Button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={t('filters_button')}
          // A popover, like the person finder's: the card look is its surface, not a Card.
          className={cx('people-filters absolute left-0 top-full z-50 mt-1.5 w-[380px] max-w-[calc(100vw-32px)] p-4 grid gap-3.5 rounded-card',
            'border border-border bg-card shadow-[var(--shadow-lg)]')}
          onKeyDown={(e) => { if (e.key === 'Escape' && !(e.target as Element).closest('[role="combobox"][aria-expanded="true"]')) { e.stopPropagation(); close(); } }}
        >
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
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-3">
      <span className="text-sm font-medium text-text">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
