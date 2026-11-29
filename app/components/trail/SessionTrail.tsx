'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ChevronLeft, FolderSearch, Heart, MapPin, Route, UserRound } from '@/lib/icons';
import { stepHref, stepId, type TrailStep, type TrailType } from '@/lib/trail/sessionTrail';
import { cx } from '@/app/components/ui/cx';
import { Sheet } from '@/app/components/ui/Sheet';
import { followTrail, useTrailEnabled } from './useSessionTrail';

/** Steps shown before the earlier ones fold into "…" (#26: the last four). */
const SHOWN = 4;

/**
 * The session trail on a desktop record band (#26, locked A): one line pinned in
 * the band's top padding. The last four steps show; earlier ones fold into "…",
 * which expands them. Every step but the current page is a link, and a deleted
 * record's step is plain text. Nothing renders for a one-step trail or with the
 * Options switch off.
 */
export function SessionTrail({ trail, className }: { trail: TrailStep[]; className?: string }) {
  const t = useTranslations('sessionTrail');
  const enabled = useTrailEnabled();
  const [expanded, setExpanded] = useState(false);
  if (!enabled || trail.length < 2) return null;
  const folded = expanded ? 0 : Math.max(0, trail.length - SHOWN);
  const shown = trail.slice(folded);
  return (
    <nav aria-label={t('label')} className={cx('session-trail', className)}>
      <ol>
        <li aria-hidden="true" className="session-trail__icon"><Route className="w-3.5 h-3.5" /></li>
        {folded > 0 && (
          <li>
            <button type="button" className="session-trail__fold focus-ring" onClick={() => setExpanded(true)}
              aria-label={t('show_earlier', { count: folded })} title={t('show_earlier', { count: folded })}>…</button>
            <Sep />
          </li>
        )}
        {shown.map((s, i) => {
          const last = i === shown.length - 1;
          return (
            <li key={`${stepId(s)}-${i}`}>
              {last ? (
                <span className="session-trail__current" aria-current="page">{s.label}</span>
              ) : s.gone ? (
                <span className="session-trail__gone" title={t('deleted')}>{s.label}<span className="sr-only"> ({t('deleted')})</span></span>
              ) : (
                <Link href={stepHref(s)} className="session-trail__link focus-ring">{s.label}</Link>
              )}
              {!last && <Sep />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Sep() {
  return <span aria-hidden="true" className="session-trail__sep">›</span>;
}

const TYPE_ICON: Record<TrailType, typeof UserRound> = { person: UserRound, family: Heart, place: MapPin, case: FolderSearch };

/**
 * The phone trail (#26, locked P1): a 44px row under the top bar naming the step
 * before this one and the length of the walk. Tapping it opens "Your path", the
 * whole trail as a list.
 */
export function PhoneTrailRow({ trail }: { trail: TrailStep[] }) {
  const t = useTranslations('sessionTrail');
  const enabled = useTrailEnabled();
  const [open, setOpen] = useState(false);
  if (!enabled || trail.length < 2) return null;
  const previous = trail[trail.length - 2];
  return (
    <>
      <button type="button" className="phone-trail focus-ring-inset md:hidden" aria-haspopup="dialog" onClick={() => setOpen(true)}
        aria-label={t('phone_row_label', { name: previous.label, count: trail.length })}>
        <ChevronLeft className="phone-trail__back" aria-hidden="true" />
        <span className="phone-trail__name">{previous.label}</span>
        <span className="phone-trail__count"><Route className="w-3.5 h-3.5" aria-hidden="true" />{t('steps', { count: trail.length })}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('label')}>
        <nav aria-label={t('label')} className="-mx-4 -mt-3">
          <ol className="phone-trail-sheet">
            {trail.map((s, i) => {
              const last = i === trail.length - 1;
              const Icon = TYPE_ICON[s.type];
              const body = (
                <>
                  <span className="phone-trail-sheet__icon" aria-hidden="true"><Icon className="w-4 h-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="phone-trail-sheet__name">{s.label}</span>
                    <span className="phone-trail-sheet__type">{s.gone ? t('deleted') : t(`type_${s.type}`)}</span>
                  </span>
                  {last && <span className="phone-trail-sheet__here">{t('here')}</span>}
                </>
              );
              return (
                <li key={`${stepId(s)}-${i}`} className={cx(last && 'is-current', s.gone && 'is-gone')}>
                  {last || s.gone ? (
                    <span className="phone-trail-sheet__row" aria-current={last ? 'page' : undefined}>{body}</span>
                  ) : (
                    <Link href={stepHref(s)} className="phone-trail-sheet__row focus-ring-inset" onClick={() => { followTrail(); setOpen(false); }}>{body}</Link>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      </Sheet>
    </>
  );
}
