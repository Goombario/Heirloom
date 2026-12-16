'use client';

import { useTranslations } from 'next-intl';
import { useLanguage } from '@/app/components/LanguageProvider';
import { useDateQualifierWords } from '@/app/components/date-input/aliases';
import { familyEventLabel } from '@/app/components/familyEventTypes';
import ProfileImage from '@/app/components/ProfileImage';
import { formatDateForDisplay } from '@/lib/date-utils';
import { EVENT_TYPES } from '@/lib/db/schema';
import { displayGivenNames, type DisplayNameParts } from '@/lib/utils/names';
import type { Citation } from '@/lib/data/types';
import type { ReportPrefs } from './useReportPrefs';

/** The name parts a report prints. */
export interface ReportNameParts extends DisplayNameParts {
  SurnamePrefix?: string | null;
  NameSuffix?: string | null;
}

/**
 * The words every report shares: names (surnames in capitals or as typed), an
 * event's "date · place", and the label of any event type, in the reader's language.
 * Never a GEDCOM tag: a custom label prints as typed, as it does on the person page.
 */
export function useReportFormat(prefs: Pick<ReportPrefs, 'surnames'>) {
  const t = useTranslations('reports');
  const tTypes = useTranslations('eventTypes');
  const tEvent = useTranslations('eventEdit');
  const { language } = useLanguage();
  const words = useDateQualifierWords();
  const date = (d: string | null | undefined) => formatDateForDisplay(d, language, words);
  const surname = (p: ReportNameParts | null | undefined) => {
    const s = [p?.SurnamePrefix, p?.LastName].map((x) => (x ?? '').trim()).filter(Boolean).join(' ');
    return prefs.surnames === 'caps' ? s.toLocaleUpperCase(language) : s;
  };
  return {
    t,
    language,
    date,
    /** "Aster ARBOR", or the unknown-name word. */
    name: (p: ReportNameParts | null | undefined, fallback?: string): string => {
      if (!p) return fallback ?? t('unknown');
      const whole = [displayGivenNames(p), surname(p), (p.NameSuffix ?? '').trim()].filter(Boolean).join(' ');
      return whole || fallback || t('unknown');
    },
    given: (p: ReportNameParts | null | undefined, fallback?: string): string => (p ? displayGivenNames(p) : '') || fallback || t('unknown'),
    /** "Feb 15, 1889 · Lumen, Asteria"; empty when neither is known. */
    event: (d: string | null | undefined, place: string | null | undefined, extra?: string | null) =>
      [date(d), (place ?? '').trim(), (extra ?? '').trim()].filter(Boolean).join(' · '),
    personEventLabel: (type: string) => (EVENT_TYPES[type] ? tTypes(type as Parameters<typeof tTypes>[0]) : type),
    familyEventLabel: (type: string) => familyEventLabel(type, tEvent),
  };
}

export type ReportFormat = ReturnType<typeof useReportFormat>;

/**
 * The report's sources as numbered notes: each citation gets the number of its
 * source and page, so the same page cited twice shares one note. Built before the
 * report renders, in reading order, so the numbers run 1, 2, 3 down the page.
 */
export class SourceNotes {
  private readonly keys = new Map<string, number>();
  readonly list: string[] = [];
  constructor(private readonly on: boolean, private readonly untitled: string) {}

  /** The note numbers for these citations; none when sources are off. */
  cite(citations: readonly Citation[] | undefined | null): number[] {
    if (!this.on || !citations) return [];
    const out: number[] = [];
    for (const c of citations) {
      const title = (c.sourceTitle ?? '').trim() || this.untitled;
      const text = [title, (c.Page ?? '').trim()].filter(Boolean).join(', ');
      const key = `${c.SourceId}|${(c.Page ?? '').trim()}`;
      let n = this.keys.get(key);
      if (n == null) {
        this.list.push(text);
        n = this.list.length;
        this.keys.set(key, n);
      }
      if (!out.includes(n)) out.push(n);
    }
    return out;
  }
}

/** Citations keyed "FactTable:FactId", as the citations client returns them. */
export type CitationMap = Record<string, Citation[]>;

/** Superscript note numbers after a fact. */
export function Sup({ n }: { n: number[] }) {
  if (n.length === 0) return null;
  return <sup className="report-sup">{n.join(',')}</sup>;
}

/** A small grey heading in capitals ("PARTNER", "CHILDREN, IN BIRTH ORDER"). */
export function ReportLabel({ children, as: Tag = 'h3' }: { children: React.ReactNode; as?: 'h2' | 'h3' | 'div' }) {
  return <Tag className="report-label">{children}</Tag>;
}

/** The numbered source notes at the end of a report. */
export function SourceList({ notes }: { notes: SourceNotes }) {
  const t = useTranslations('reports');
  if (notes.list.length === 0) return null;
  return (
    <section className="report-section">
      <ReportLabel as="h2">{t('sources')}</ReportLabel>
      {/* Run together as on the locked sheet: "1. Parish book · 2. Marriage index". */}
      <p className="report-sources">
        {notes.list.map((s, i) => <span key={i}>{i > 0 && ' · '}<span className="whitespace-nowrap">{i + 1}.</span> {s}</span>)}
      </p>
    </section>
  );
}

/** Notes, one paragraph each. */
export function NoteList({ notes, heading }: { notes: readonly { Id: number; Text: string }[]; heading?: string }) {
  const t = useTranslations('reports');
  const kept = notes.filter((n) => n.Text.trim());
  if (kept.length === 0) return null;
  return (
    <section className="report-section">
      <ReportLabel as="h2">{heading ?? t('notes')}</ReportLabel>
      {kept.map((n) => <p key={n.Id} className="report-note">{n.Text.trim()}</p>)}
    </section>
  );
}

/** A person's photo on the page, when Include photos is on and they have one. */
export function ReportPhoto({ mediaId, treeId, name, size = 'md' }: { mediaId: number | null | undefined; treeId: number | null; name: string; size?: 'sm' | 'md' }) {
  if (!mediaId) return null;
  const px = size === 'sm' ? 44 : 96;
  return (
    <span className={`report-photo report-photo-${size}`}>
      <ProfileImage mediaId={mediaId} treeId={treeId} alt={name} containerWidth={px} containerHeight={Math.round(px * 4 / 3)} thumbSize={256} circular={false} fillParent loading="eager" />
    </span>
  );
}
