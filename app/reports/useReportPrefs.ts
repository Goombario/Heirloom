'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/app/components/LanguageProvider';
import { defaultPaper, PAPER_SIZES, type PaperSize } from '@/lib/print/jpeg-pdf';

/** The report options in Display (#482): kept on this device, like the tree's. */
export interface ReportPrefs {
  surnames: 'caps' | 'typed';
  paper: PaperSize;
  sources: boolean;
  notes: boolean;
  photos: boolean;
  /** Ancestors and descendants, counting the start person. */
  generations: number;
}

export const REPORT_GENERATIONS_MIN = 2;
export const REPORT_GENERATIONS_MAX = 10;
const KEY = 'report:prefs';

function read(fallbackPaper: PaperSize): ReportPrefs {
  const base: ReportPrefs = { surnames: 'caps', paper: fallbackPaper, sources: true, notes: true, photos: false, generations: 4 };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ReportPrefs> | null;
    if (!raw || typeof raw !== 'object') return base;
    const gens = Number(raw.generations);
    return {
      surnames: raw.surnames === 'typed' ? 'typed' : 'caps',
      paper: PAPER_SIZES.includes(raw.paper as PaperSize) ? raw.paper as PaperSize : fallbackPaper,
      sources: raw.sources !== false,
      notes: raw.notes !== false,
      photos: raw.photos === true,
      generations: Number.isInteger(gens) && gens >= REPORT_GENERATIONS_MIN && gens <= REPORT_GENERATIONS_MAX ? gens : base.generations,
    };
  } catch {
    return base;
  }
}

export function useReportPrefs(): [ReportPrefs, (patch: Partial<ReportPrefs>) => void] {
  const { language } = useLanguage();
  const [prefs, setPrefs] = useState<ReportPrefs>(() => ({ surnames: 'caps', paper: defaultPaper(language), sources: true, notes: true, photos: false, generations: 4 }));
  // Read after mount: the server render has no storage.
  useEffect(() => { setPrefs(read(defaultPaper(language))); }, [language]);
  const update = useCallback((patch: Partial<ReportPrefs>) => {
    setPrefs((was) => {
      const next = { ...was, ...patch };
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: the choice lasts this visit */ }
      return next;
    });
  }, []);
  return [prefs, update];
}
