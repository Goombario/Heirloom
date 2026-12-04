'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronUp } from '@/lib/icons';
import { cx } from '@/app/components/ui/cx';
import type { FanResearchKind } from '@/lib/tree/fan-views';

export interface FanKeyRow {
  id: string;
  label: string;
  /** The swatch fill, or null for a plain (card) segment. */
  fill: string | null;
  count: number;
  /** Research helps: the row's symbol, drawn in colourblind mode. */
  kind?: FanResearchKind;
}

/**
 * The fan chart's key for a research view (#394 V1): what each colour means and how
 * many people in the fan fall under it. Hovering or focusing a row picks those people
 * out; a click keeps it, a second click clears it. On a phone it folds into a pill.
 */
export function FanKey({ title, subtitle, rows, active, pinned, onHover, onPin, symbols, phone, placement }: {
  title: string;
  subtitle?: string;
  rows: FanKeyRow[];
  active: string | null;
  pinned: string | null;
  onHover: (id: string | null) => void;
  onPin: (id: string | null) => void;
  /** Colourblind mode: the Research helps symbols show in the key too. */
  symbols: boolean;
  phone: boolean;
  /** 'canvas' floats top left (bottom left on a phone); 'export' sits in the saved picture. */
  placement: 'canvas' | 'export';
}) {
  const t = useTranslations('treeView');
  const [open, setOpen] = useState(false);
  const exporting = placement === 'export';

  if (phone && !open && !exporting) {
    return (
      <button
        type="button"
        data-fan-controls=""
        className="absolute left-3 bottom-3 z-10 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-text shadow-sm focus-ring"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => setOpen(true)}
        aria-expanded={false}
      >
        <MiniSwatches rows={rows} />
        {title}
        <ChevronUp className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      className={cx(
        'fan-key z-10 rounded-[10px] border border-border bg-card text-text shadow-sm',
        exporting ? 'inline-block px-3 py-2.5' : phone ? 'absolute left-3 right-3 bottom-3 px-3 py-2.5' : 'absolute left-3 top-3 w-56 px-3 py-2.5',
      )}
      data-fan-key=""
      onPointerDown={(e) => e.stopPropagation()}
      onMouseLeave={() => onHover(null)}
    >
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold">{title}</div>
          {subtitle && <div className="text-meta text-text-muted">{subtitle}</div>}
        </div>
        {phone && !exporting && (
          <button type="button" className="btn-close -mr-1 -mt-0.5" aria-label={t('fan_key_fold')} title={t('fan_key_fold')} onClick={() => setOpen(false)}>
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <ul className={cx('mt-1.5', exporting && 'grid grid-cols-2 gap-x-5')} aria-label={title}>
        {rows.map((r) => {
          const on = active === r.id;
          const body = (
            <>
              <Swatch row={r} symbol={symbols} />
              <span className="flex-1 min-w-0 text-left">{r.label}</span>
              {!exporting && <span className="tabular-nums text-xs text-text-muted">{r.count}</span>}
            </>
          );
          return (
            <li key={r.id}>
              {exporting ? (
                <div className="flex items-center gap-2 py-0.5 text-meta">{body}</div>
              ) : (
                <button
                  type="button"
                  aria-pressed={pinned === r.id}
                  className={cx('flex w-full items-center gap-2 rounded-md px-1 py-[3px] text-meta cursor-pointer focus-ring-inset hover:bg-hover-surface', on && 'bg-surface-2 ring-1 ring-[color:var(--color-text)]')}
                  onMouseEnter={() => onHover(r.id)}
                  onFocus={() => onHover(r.id)}
                  onBlur={() => onHover(null)}
                  onClick={() => onPin(pinned === r.id ? null : r.id)}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Swatch({ row, symbol }: { row: FanKeyRow; symbol: boolean }) {
  if (row.kind) {
    return (
      <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true" className="shrink-0">
        <circle r="7.25" fill={row.fill ?? 'var(--card)'} stroke="var(--border)" />
        {symbol && <FanSymbol kind={row.kind} />}
      </svg>
    );
  }
  return <span aria-hidden="true" className="shrink-0 w-3.5 h-3.5 rounded-[4px] border border-border" style={{ background: row.fill ?? 'var(--card)' }} />;
}

function MiniSwatches({ rows }: { rows: FanKeyRow[] }) {
  return (
    <span aria-hidden="true" className="inline-flex overflow-hidden rounded-[4px] border border-border">
      {rows.slice(0, 4).map((r) => <i key={r.id} className="block w-[7px] h-3.5" style={{ background: r.fill ?? 'var(--card)' }} />)}
    </span>
  );
}

/** A Research helps symbol, centred on (0, 0), about 8 units across. */
export function FanSymbol({ kind }: { kind: FanResearchKind }) {
  const stroke = { stroke: 'var(--text)', fill: 'none', strokeWidth: 1.5, strokeLinecap: 'round' as const };
  switch (kind) {
    case 'problem': return <text x="0" y="0.6" textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight={700} fill="var(--text)">!</text>;
    case 'look': return <text x="0" y="0.6" textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight={700} fill="var(--text)">?</text>;
    case 'case': return <g {...stroke}><circle cx="-1" cy="-1" r="3" /><path d="M1.2 1.2 3.6 3.6" /></g>;
    case 'parents': return <path d="M-3.5 0H3.5M0 -3.5V3.5" {...stroke} strokeWidth={1.6} />;
  }
}
