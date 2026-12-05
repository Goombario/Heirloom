'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SlidersHorizontal } from '@/lib/icons';
import { Button } from './Button';
import { cx } from './cx';

/**
 * A list page's Filters button (#312, option A): the filters live in a popover
 * beside the search box, one `FilterRow` each, and apply as they are picked. The
 * toolbar then shows only the active filters, as chips. People, Families and
 * Research share it so the three lists filter the same way.
 */
export function FiltersPopover({ count, children, size = 'md', align = 'start' }: {
  /** Active filters, shown on the button. */
  count: number;
  children: React.ReactNode;
  /** The button's control height: `sm` in a compact pane such as the case journal. */
  size?: 'sm' | 'md';
  /** Which edge the panel lines up with: `end` for a button near the right of a narrow pane. */
  align?: 'start' | 'end';
}) {
  const t = useTranslations('common');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element;
      // A SelectField's list portals to <body>; a pick there is inside the popover.
      if (wrapRef.current?.contains(target) || target.closest?.('[role="listbox"]')) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const close = () => { setOpen(false); buttonRef.current?.focus(); };

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <Button
        ref={buttonRef}
        variant="outline"
        size={size}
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
          className={cx('list-filters absolute top-full', align === 'end' ? 'right-0' : 'left-0', 'z-50 mt-1.5 w-[380px] max-w-[calc(100vw-32px)] p-4 grid gap-3.5 rounded-card',
            'border border-border bg-card shadow-[var(--shadow-lg)]')}
          onKeyDown={(e) => { if (e.key === 'Escape' && !(e.target as Element).closest('[role="combobox"][aria-expanded="true"]')) { e.stopPropagation(); close(); } }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** One labelled filter in a `FiltersPopover`. */
export function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-3">
      <span className="text-sm font-medium text-text">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** The toolbar's "Clear all" after the active filter chips. */
export function ClearAllFilters({ onClick }: { onClick: () => void }) {
  const t = useTranslations('common');
  return (
    <button
      type="button"
      onClick={onClick}
      className="muted text-meta py-0 px-1 shrink-0"
      style={{ background: 'none', border: 'none', cursor: 'pointer' }}
    >
      {t('clear_all')}
    </button>
  );
}
