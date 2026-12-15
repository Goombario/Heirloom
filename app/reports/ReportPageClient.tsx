'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Button, EmptyState, InlineDataError, PageShell, SegmentedControl, showErrorToast } from '@/app/components/ui';
import { PersonFinder } from '@/app/components/ui/PersonFinder';
import PersonAvatar from '@/app/components/PersonAvatar';
import { useTree } from '@/app/contexts/TreeContext';
import { useActiveTreeName } from '@/app/hooks/useActiveTreeName';
import { DisplayPopover } from '@/app/tree/TreeControlBar';
import { DisplaySwitch, RangeRow } from '@/app/tree/TreeDisplayControls';
import { getDataClient } from '@/lib/data';
import { PAPER_SIZES, type PaperSize } from '@/lib/print/jpeg-pdf';
import { initialsFromName } from '@/lib/utils/initials';
import { Download, RefreshCw } from '@/lib/icons';
import { formatDateForDisplay } from '@/lib/date-utils';
import { parseIdParam } from '@/lib/utils/parse-id';
import { useReportPrefs, REPORT_GENERATIONS_MAX, REPORT_GENERATIONS_MIN, type ReportPrefs } from './useReportPrefs';
import { LIST_KINDS, useReportData, type ReportKind } from './useReportData';
import { useReportFormat } from './reportKit';
import { FamilyGroupSheet } from './FamilyGroupSheet';
import { PersonSummary } from './PersonSummary';
import { AncestorsReport, DescendantsReport } from './LineReports';
import { BirthdaysReport, SurnamesReport } from './ListReports';

const KINDS: readonly ReportKind[] = ['family', 'person', 'ancestors', 'descendants', 'birthdays', 'surnames'];

/** Who the strip shows, and where each report kind of theirs starts. */
interface Subject {
  name: string;
  sex: string | null;
  photoMediaId: number | null;
  /** The person the person reports start from. */
  personId: number | null;
  /** The family the group sheet shows: the person's first partnership. */
  familyId: number | null;
}

/** The person or family the report is about, for the strip; null while it loads or for the lists. */
function useSubject(kind: ReportKind, id: number | null, treeId: number | null, unknown: string): Subject | null {
  const [state, setState] = useState<{ key: string; subject: Subject } | null>(null);
  const key = `${kind === 'family' ? 'f' : 'p'}:${id}:${treeId}`;
  const isList = (LIST_KINDS as readonly string[]).includes(kind);
  useEffect(() => {
    if (isList || id == null) return;
    let live = true;
    (async () => {
      try {
        const c = await getDataClient();
        let subject: Subject;
        if (kind === 'family') {
          const d = await c.families.get(id, treeId);
          const a = d.husband ?? null;
          const b = d.wife ?? null;
          const names = [a, b].filter(Boolean).map((p) => `${p!.FirstName ?? ''} ${p!.LastName ?? ''}`.trim() || unknown);
          const first = a ?? b;
          const list = first ? await c.people.list({ treeId }).catch(() => null) : null;
          subject = {
            name: names.join(' & ') || unknown,
            sex: first?.Sex ?? null,
            photoMediaId: first ? list?.people.find((p) => p.Id === first.Id)?.PrimaryMediaId ?? null : null,
            personId: first?.Id ?? null,
            familyId: id,
          };
        } else {
          const p = await c.people.get(id, treeId);
          const photo = await c.people.list({ treeId }).then((l) => l.people.find((x) => x.Id === id)?.PrimaryMediaId ?? null).catch(() => null);
          subject = {
            name: `${p.EffectiveFirstName ?? p.FirstName ?? ''} ${p.LastName ?? ''}`.trim() || unknown,
            sex: p.Sex,
            photoMediaId: photo,
            personId: id,
            familyId: p.spouses?.[0]?.family.Id ?? null,
          };
        }
        if (live) setState({ key, subject });
      } catch {
        // The report below says what went wrong.
      }
    })();
    return () => { live = false; };
  }, [key, kind, id, treeId, isList, unknown]);
  return state?.key === key ? state.subject : null;
}

/**
 * The report page (#482): the tree page's navy strip with the report kind in the
 * segmented control and its options in Display, over one paper page. The download
 * button prints it or saves it as a PDF through the print dialog.
 */
export default function ReportPageClient() {
  const t = useTranslations('reports');
  const params = useSearchParams();
  const router = useRouter();
  const locale = useLocale();
  const { activeTreeId } = useTree();
  const treeName = useActiveTreeName();
  const [prefs, setPrefs] = useReportPrefs();
  const kindParam = params.get('kind') as ReportKind | null;
  const kind: ReportKind = kindParam && KINDS.includes(kindParam) ? kindParam : 'person';
  const id = parseIdParam(params.get('id'));
  const isList = (LIST_KINDS as readonly string[]).includes(kind);
  const subject = useSubject(kind, id, activeTreeId, t('unknown'));
  const state = useReportData(isList || id != null
    ? { kind, id, treeId: activeTreeId, sources: prefs.sources, notes: prefs.notes, photos: prefs.photos }
    : null);
  const f = useReportFormat(prefs);
  const paper = useRef<HTMLDivElement>(null);

  const go = (k: ReportKind, to: number | null) => {
    const q = new URLSearchParams({ kind: k });
    if (to != null) q.set('id', String(to));
    router.replace(`/reports?${q.toString()}`);
  };

  const kindOptions = isList
    ? LIST_KINDS.map((k) => ({ v: k, l: t(`kind_${k}`) }))
    : (['family', 'person', 'ancestors', 'descendants'] as const).map((k) => {
        const can = k === 'family' ? subject?.familyId != null : subject?.personId != null;
        return { v: k, l: t(`kind_${k}`), disabled: !can, title: !can && subject ? (k === 'family' ? t('no_family_tip') : t('no_person_tip')) : undefined };
      });
  const switchKind = (v: string) => {
    const k = v as ReportKind;
    if (isList) return go(k, null);
    go(k, k === 'family' ? subject?.familyId ?? null : subject?.personId ?? null);
  };

  const pickPerson = async (personId: number) => {
    if (kind !== 'family') return go(kind, personId);
    try {
      const c = await getDataClient();
      const p = await c.people.get(personId, activeTreeId);
      const fam = p.spouses?.[0]?.family.Id;
      if (fam == null) { showErrorToast(t('no_family_for', { name: `${p.FirstName ?? ''} ${p.LastName ?? ''}`.trim() || t('unknown') })); return; }
      go('family', fam);
    } catch {
      showErrorToast(t('load_failed'));
    }
  };

  const title = (() => {
    switch (kind) {
      case 'family': return t('title_family');
      case 'person': return t('title_person');
      case 'ancestors': return t('title_ancestors', { name: subject?.name ?? '' });
      case 'descendants': return t('title_descendants', { name: subject?.name ?? '' });
      case 'birthdays': return t('title_birthdays');
      case 'surnames': return t('title_surnames');
    }
  })();
  const prepared = formatDateForDisplay(new Date().toISOString().slice(0, 10), locale);

  return (
    <PageShell variant="workspace">
      <div className="dark-island tree-control-bar report-bar shrink-0 px-4 py-2 bg-[color:var(--color-hero-bg)]">
        <h1 className="sr-only">{t('page_title')}</h1>
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => { if (paper.current) printReport(paper.current, prefs.paper, title, t('page_n_of', { n: '{n}', total: '{total}' })); }}
            disabled={state.phase !== 'ready'}
            aria-label={t('print')}
            title={t('print')}
            className="grid place-items-center w-8 h-8 shrink-0 rounded-btn border border-[color:var(--color-control-border)] text-text cursor-pointer hover:bg-surface-2 focus-ring disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
          </button>

          {!isList && (
            <>
              <span className="max-md:hidden h-6 w-px shrink-0 bg-[color:var(--color-border)] mx-1" aria-hidden="true" />
              <div className="flex items-center gap-2 min-w-0">
                {subject && (
                  <>
                    <PersonAvatar as="span" size={30} mediaId={subject.photoMediaId} sex={subject.sex} initials={initialsFromName(subject.name)} name={subject.name} treeId={activeTreeId} className="shrink-0" />
                    <span className="text-sm font-medium text-text truncate">{subject.name}</span>
                  </>
                )}
                <PersonFinder
                  title={kind === 'family' ? t('change_family_title') : t('change_person_title')}
                  treeId={activeTreeId}
                  onPick={(p) => void pickPerson(p.Id)}
                  trigger={(props) => (
                    <Button {...props} variant="outline" size="sm" className="shrink-0 rounded-full! whitespace-nowrap" icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}>
                      {kind === 'family' ? t('change_family') : t('change_person')}
                    </Button>
                  )}
                />
              </div>
            </>
          )}

          <div className="flex-1" />

          {/* On a phone the kinds scroll sideways rather than run off the strip. */}
          <div className="hscroll-strip max-w-full min-w-0">
            <SegmentedControl className="shrink-0 [&_button]:whitespace-nowrap" aria-label={t('kind')} value={kind} onChange={switchKind} options={kindOptions} />
          </div>
          <DisplayPopover label={t('display')} title={t('display_title')}>
            <ReportOptions kind={kind} prefs={prefs} onChange={setPrefs} />
          </DisplayPopover>
        </div>
      </div>

      <div className="report-desk">
        {!isList && id == null ? (
          <EmptyState variant="empty" title={t('none_title')} message={t('none_message')} className="max-w-xl mx-auto" />
        ) : state.phase === 'error' ? (
          <InlineDataError className="max-w-xl mx-auto" message={t('load_failed')} retryLabel={t('retry')} onRetry={() => router.refresh()} />
        ) : (
          <div ref={paper} className={`report-paper report-paper-${prefs.paper}`} aria-busy={state.phase === 'loading'}>
            <header className="report-head">
              <div className="report-title">{title}</div>
              <div className="report-tree">{treeName}</div>
            </header>
            {state.phase === 'loading' ? <ReportSkeleton /> : (
              <div className="report-body">
                {state.report.kind === 'family' && <FamilyGroupSheet data={state.report.data} prefs={prefs} f={f} treeId={activeTreeId} />}
                {state.report.kind === 'person' && <PersonSummary data={state.report.data} prefs={prefs} f={f} treeId={activeTreeId} />}
                {state.report.kind === 'ancestors' && <AncestorsReport data={state.report.data} prefs={prefs} f={f} treeId={activeTreeId} />}
                {state.report.kind === 'descendants' && <DescendantsReport data={state.report.data} prefs={prefs} f={f} treeId={activeTreeId} />}
                {state.report.kind === 'birthdays' && <BirthdaysReport data={state.report.data} f={f} />}
                {state.report.kind === 'surnames' && <SurnamesReport data={state.report.data} f={f} />}
              </div>
            )}
            <footer className="report-foot">{t('prepared', { date: prepared })}</footer>
          </div>
        )}
      </div>
    </PageShell>
  );
}

function ReportSkeleton() {
  return (
    <div className="flex flex-col gap-3 py-4" aria-hidden="true">
      {[70, 90, 55, 80, 60].map((w, i) => <span key={i} className="skeleton block h-3 rounded-[4px]" style={{ width: `${w}%` }} />)}
    </div>
  );
}

/** Display: how names print, the paper, generations for the line reports, and what to include. */
function ReportOptions({ kind, prefs, onChange }: { kind: ReportKind; prefs: ReportPrefs; onChange: (p: Partial<ReportPrefs>) => void }) {
  const t = useTranslations('reports');
  const isList = kind === 'birthdays' || kind === 'surnames';
  return (
    <>
      <div>
        <div className="eyebrow mb-2">{t('opt_surnames')}</div>
        <SegmentedControl fullWidth aria-label={t('opt_surnames')} value={prefs.surnames} onChange={(v) => onChange({ surnames: v as ReportPrefs['surnames'] })}
          options={[{ v: 'caps', l: t('opt_caps') }, { v: 'typed', l: t('opt_typed') }]} />
      </div>
      <div>
        <div className="eyebrow mb-2">{t('opt_paper')}</div>
        <SegmentedControl fullWidth aria-label={t('opt_paper')} value={prefs.paper} onChange={(v) => onChange({ paper: v as PaperSize })}
          options={PAPER_SIZES.map((v) => ({ v, l: t(`paper_${v}`) }))} />
      </div>
      {(kind === 'ancestors' || kind === 'descendants') && (
        <RangeRow label={t('opt_generations')} value={prefs.generations} min={REPORT_GENERATIONS_MIN} max={REPORT_GENERATIONS_MAX} onChange={(v) => onChange({ generations: v })} />
      )}
      {!isList && (
        <>
          <DisplaySwitch label={t('opt_sources')} checked={prefs.sources} onChange={(v) => onChange({ sources: v })} />
          <DisplaySwitch label={t('opt_notes')} checked={prefs.notes} onChange={(v) => onChange({ notes: v })} />
          <DisplaySwitch label={t('opt_photos')} checked={prefs.photos} onChange={(v) => onChange({ photos: v })} />
        </>
      )}
    </>
  );
}

const PAGE_SIZE: Record<PaperSize, string> = { letter: 'letter', a4: 'A4', legal: 'legal' };

/**
 * Print the page, or save it as a PDF from the print dialog. A copy of the paper
 * goes straight into the body, as the case report's print does: printing lays the
 * page out at paper width, which can re-render the page underneath while the dialog
 * is open. The page size follows the Paper option; where the browser supports page
 * margin boxes (Chromium), each page is numbered.
 */
function printReport(source: HTMLElement, paper: PaperSize, title: string, pageWords: string) {
  const copy = source.cloneNode(true) as HTMLElement;
  copy.className = 'report-print';
  const style = document.createElement('style');
  const [before, after] = pageWords.split('{n}');
  const [mid, end] = (after ?? '').split('{total}');
  const q = (s: string | undefined) => JSON.stringify(s ?? '');
  style.textContent = `@page { size: ${PAGE_SIZE[paper]}; margin: 0.55in 0.6in 0.6in; @bottom-right { content: ${q(before)} counter(page) ${q(mid)} counter(pages) ${q(end)}; font: 8pt sans-serif; color: #555; } }`;
  const oldTitle = document.title;
  // The dialog offers the tab's title as the PDF's name.
  document.title = title;
  document.head.appendChild(style);
  document.body.appendChild(copy);
  const done = () => {
    copy.remove();
    style.remove();
    document.title = oldTitle;
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  const pictures = [...copy.querySelectorAll('img')];
  void Promise.all(pictures.map((img) => img.decode().catch(() => {}))).then(() => window.print());
}
