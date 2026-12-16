'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FamilyWithSpouseNames } from '@/lib/db/queries/families';
import { getDataClient } from '@/lib/data';
import { formatYearOrEmpty } from '@/lib/date-utils';
import { initialsFromName } from '@/lib/utils/initials';
import { Search } from '@/lib/icons';
import { useNoAutofill } from '@/app/hooks/useNoAutofill';
import PersonAvatar from '@/app/components/PersonAvatar';
import { cx } from '@/app/components/ui';

interface TriggerProps {
  ref: React.RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  'aria-haspopup': 'dialog';
  'aria-expanded': boolean;
  'aria-controls'?: string;
}

/**
 * The report strip's family finder: the family group sheet's "Change family" searches
 * families, by either partner's name, so someone with two partners shows up once for
 * each family. Drawn and keyed like `PersonFinder`: ↑/↓ move, Enter picks, Escape
 * closes and returns focus, a press outside or tabbing out closes it.
 */
export function FamilyFinder({ trigger, title, treeId, onPick }: {
  trigger: (props: TriggerProps) => React.ReactNode;
  /** The popover's accessible name ("Find a family by one of its partners"). */
  title: string;
  treeId: number | null;
  onPick: (familyId: number) => void;
}) {
  const t = useTranslations('reports');
  const tk = useTranslations('detailKit');
  const noAutofill = useNoAutofill();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FamilyWithSpouseNames[] | null>(null);
  const [status, setStatus] = useState<'idle' | 'searching' | 'failed'>('idle');
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const popId = `${baseId}-pop`;
  const listId = `${baseId}-list`;
  const optId = (i: number) => `${baseId}-opt-${i}`;

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setQuery('');
    setResults(null);
    setStatus('idle');
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const typed = query.trim();
  useEffect(() => {
    if (!open || typed.length < 2) return;
    let live = true;
    const timer = setTimeout(async () => {
      setStatus('searching');
      try {
        const found = await (await getDataClient()).families.search(typed, treeId);
        if (!live) return;
        setResults(found);
        setStatus('idle');
        setActive(0);
      } catch {
        if (live) { setResults([]); setStatus('failed'); }
      }
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [typed, open, treeId]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onDown = (e: PointerEvent) => { if (!wrapRef.current?.contains(e.target as Node)) close(false); };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, close]);

  const options = typed.length >= 2 && results ? results : [];
  const activeIndex = options.length ? Math.min(active, options.length - 1) : -1;
  const choose = (f: FamilyWithSpouseNames) => { onPick(f.Id); close(true); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (options.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % options.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + options.length) % options.length); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(options[activeIndex]); }
  };

  const onBlur = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && !wrapRef.current?.contains(next)) close(false);
  };

  return (
    <div ref={wrapRef} className="relative" onBlur={open ? onBlur : undefined}>
      {trigger({
        ref: triggerRef,
        onClick: () => (open ? close(false) : setOpen(true)),
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-controls': open ? popId : undefined,
      })}
      {open && (
        <div
          id={popId}
          role="dialog"
          aria-label={title}
          onKeyDown={onKeyDown}
          className="island-pop absolute left-0 top-full z-50 mt-1.5 w-[380px] max-w-[calc(100vw-32px)] rounded-lg border border-border bg-card shadow-[var(--shadow-lg)] text-left"
        >
          <div className="flex items-center gap-2 border-b border-border-light px-3 py-2">
            <Search className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-label={title}
              aria-expanded={options.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeIndex >= 0 ? optId(activeIndex) : undefined}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); if (e.target.value.trim().length < 2) { setResults(null); setStatus('idle'); } }}
              placeholder={t('family_search_placeholder')}
              className="input-nozoom flex-1 min-w-0 border-0 bg-transparent py-1 text-base text-text outline-none placeholder:text-text-muted"
              {...noAutofill('report-family-finder')}
            />
          </div>
          <div id={listId} role="listbox" aria-label={title} className="max-h-[320px] overflow-y-auto p-1.5">
            {options.map((f, i) => {
              const a = f.husbandName?.trim() || null;
              const b = f.wifeName?.trim() || null;
              const couple = [a, b].filter(Boolean).join(' & ') || t('unknown');
              const year = formatYearOrEmpty(f.MarriageDate);
              const detail = [year ? t('married_year', { year }) : null, t('family_children', { count: Number(f.childCount) })].filter(Boolean).join(' · ');
              return (
                <div key={f.Id} id={optId(i)} role="option" aria-selected={i === activeIndex}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => choose(f)} onMouseEnter={() => setActive(i)}
                  className={cx('flex items-center gap-2.5 rounded-btn px-2 py-1.5 cursor-pointer', i === activeIndex && 'bg-surface-2')}
                >
                  <span className="flex shrink-0 -space-x-2" aria-hidden="true">
                    <PersonAvatar as="span" size={28} name={a ?? ''} initials={initialsFromName(a ?? '')} sex={f.partner1Sex} mediaId={f.husbandMediaId} focalX={f.husbandFocalX} focalY={f.husbandFocalY} focalRadius={f.husbandFocalRadius} treeId={treeId} />
                    <PersonAvatar as="span" size={28} name={b ?? ''} initials={initialsFromName(b ?? '')} sex={f.partner2Sex} mediaId={f.wifeMediaId} focalX={f.wifeFocalX} focalY={f.wifeFocalY} focalRadius={f.wifeFocalRadius} treeId={treeId} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-text">{couple}</span>
                    <span className="truncate text-meta text-text-muted">{detail}</span>
                  </span>
                </div>
              );
            })}
          </div>
          {typed.length < 2 && <div className="px-3.5 pb-2.5 text-sm text-text-muted">{t('family_search_hint')}</div>}
          {typed.length >= 2 && status === 'searching' && results == null && (
            <div className="px-3.5 pb-2.5 text-sm text-text-muted" role="status">{tk('finder_searching')}</div>
          )}
          {typed.length >= 2 && status === 'failed' && (
            <div className="px-3.5 pb-2.5 text-sm text-[color:var(--color-error)]" role="alert">{tk('finder_failed')}</div>
          )}
          {typed.length >= 2 && status === 'idle' && results != null && results.length === 0 && (
            <div className="px-3.5 pb-2.5 text-sm text-text-muted" role="status">{t('family_search_none', { query: typed })}</div>
          )}
        </div>
      )}
    </div>
  );
}
