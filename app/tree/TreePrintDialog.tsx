'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import Modal from '@/app/components/Modal';
import { Button, DialogHeader, SegmentedControl } from '@/app/components/ui';
import { ChevronLeft, ChevronRight } from '@/lib/icons';
import { useLanguage } from '@/app/components/LanguageProvider';
import { PedigreeDrawing, usePedigreeText } from '@/app/components/tree/PedigreeChart';
import type { TreeNode } from '@/app/components/tree/types';
import { layoutPedigree, pedigreeFrame, pedigreeSheets, PEDIGREE_PAGE_GENERATIONS, type PedigreeSheet } from '@/lib/tree/pedigree';
import { dataUrlBytes, defaultPaper, jpegPdf, pagePoints, PAPER_SIZES, type PaperSize } from '@/lib/print/jpeg-pdf';
import { usePedigreeFacts } from './usePedigreeFacts';
import { DisplaySwitch } from './TreeDisplayControls';

/** CSS pixels per point: pages are drawn at 96 dpi and named in points. */
const PX_PER_PT = 96 / 72;
/** Half an inch of margin all round. */
const MARGIN = 48;
const TITLE_H = 64;
const FOOT_H = 22;
const PREVIEW_W = 460;
/** Pictures are made at twice the page's pixels: about 190 dpi on paper. */
const PIXEL_RATIO = 2;

/** Printed pages are always black on white, whatever the app's theme. */
const PAPER_STYLE = {
  '--card': '#ffffff', '--surface': '#ffffff', '--surface-2': '#f2f2f2', '--text': '#1b1b1b', '--color-text': '#1b1b1b',
  '--text-muted': '#555555', '--color-text-muted': '#555555', '--border': '#8a8a8a', '--color-tree-edge': '#8a8a8a', '--primary': '#1b1b1b',
  background: '#ffffff', color: '#1b1b1b',
} as React.CSSProperties;

export interface TreePrintView {
  /** The chart on screen, in the dialog's Chart choice ("Fan chart", "Tree"…). */
  label: string;
  /** The printed title, such as "Descendants of Clara Holt". */
  title: string;
  /** The whole drawing as a JPEG, as the Image export makes it. */
  capture: () => Promise<string>;
}

type Chart = 'pedigree' | 'view';

/**
 * PDF or print (#410 X1): the pedigree as numbered charts, 4 or 5 generations to a
 * page with continuation charts for the lines that run off it, or the chart on
 * screen as one sheet fitted to the page. Paper defaults by language, landscape.
 * Save PDF makes the file here (each page a picture); Print… opens the browser's
 * print dialog with the same pages.
 */
export function TreePrintDialog({ open, onClose, root, treeName, treeId, view }: {
  open: boolean;
  onClose: () => void;
  /** The ancestors tree the pedigree charts are drawn from. */
  root: TreeNode;
  treeName: string;
  treeId: number | null | undefined;
  /** The chart on screen when it isn't the pedigree, offered as one fitted sheet. */
  view: TreePrintView | null;
}) {
  const t = useTranslations('treeView');
  const locale = useLocale();
  const { language } = useLanguage();
  const titleId = useId();
  const [chart, setChart] = useState<Chart>('pedigree');
  const [paper, setPaper] = useState<PaperSize>(() => defaultPaper(language));
  const [landscape, setLandscape] = useState(true);
  const [perPage, setPerPage] = useState<number>(PEDIGREE_PAGE_GENERATIONS[0]);
  const [continuation, setContinuation] = useState(true);
  const [titleBlock, setTitleBlock] = useState(true);
  const [places, setPlaces] = useState(true);
  const [page, setPage] = useState(0);
  const [viewImage, setViewImage] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const facts = usePedigreeFacts(open, treeId, null);
  const text = usePedigreeText(facts, { places, boxes: 'full' });
  const renderRef = useRef<HTMLDivElement>(null);

  const [wPt, hPt] = pagePoints(paper, landscape);
  const pageW = Math.round(wPt * PX_PER_PT);
  const pageH = Math.round(hPt * PX_PER_PT);
  const { sheets, truncated } = useMemo(() => pedigreeSheets(root, perPage, { continuation }), [root, perPage, continuation]);
  const pages = chart === 'pedigree' ? sheets.length : 1;
  useEffect(() => { setPage(0); }, [chart, perPage, continuation]);
  useEffect(() => { if (!view) setChart('pedigree'); }, [view]);

  // The chart on screen is captured once, when it is first picked.
  useEffect(() => {
    if (!open || chart !== 'view' || !view || viewImage) return;
    let live = true;
    view.capture().then((url) => { if (live) setViewImage(url); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, chart, view, viewImage]);

  const printed = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date());
  const sheetTitle = (s: PedigreeSheet) => t('print_ancestors_of', { name: s.root.name });
  const sheetSub = (i: number) => {
    const s = sheets[i];
    const parts = [t('print_chart_n_of', { n: i + 1, total: sheets.length }), treeName, t('print_printed', { date: printed })];
    if (s.from) parts.splice(1, 0, t('print_continues', { chart: s.from.sheet, n: s.from.n }));
    return parts.join(' · ');
  };

  const renderPage = (i: number) => {
    const inner = { x: MARGIN, y: MARGIN + (titleBlock ? TITLE_H : 0), w: pageW - 2 * MARGIN, h: pageH - 2 * MARGIN - (titleBlock ? TITLE_H : 0) - FOOT_H };
    if (chart === 'view' && view) {
      return (
        <PaperPage key="view" width={pageW} height={pageH}>
          {titleBlock && <TitleBlock title={view.title} sub={[view.label, treeName, t('print_printed', { date: printed })].join(' · ')} />}
          {viewImage && (
            // eslint-disable-next-line @next/next/no-img-element -- a data URL made in the browser, sized to the page.
            <img src={viewImage} alt="" style={{ position: 'absolute', left: inner.x, top: inner.y, width: inner.w, height: inner.h + FOOT_H, objectFit: 'contain' }} />
          )}
        </PaperPage>
      );
    }
    const sheet = sheets[i];
    const layout = layoutPedigree(sheet.root, { generations: perPage, boxes: 'full', gaps: false });
    const frame = pedigreeFrame(perPage, 'full');
    const pad = 36;
    const vb = `${frame.x - 4} ${frame.y - 4} ${frame.width + pad} ${frame.height + 8}`;
    return (
      <PaperPage key={i} width={pageW} height={pageH}>
        {titleBlock && <TitleBlock title={sheetTitle(sheet)} sub={sheetSub(i)} />}
        <svg viewBox={vb} preserveAspectRatio="xMidYMid meet" style={{ position: 'absolute', left: inner.x, top: inner.y, width: inner.w, height: inner.h }}>
          <PedigreeDrawing
            layout={layout}
            text={text}
            numbers
            hideGaps
            more={(b) => {
              const next = sheet.next.get(b.n);
              return next ? (
                <text x={b.x + b.w + 6} y={b.y + b.h / 2} dominantBaseline="central" fontSize={11} fontWeight={600} fill="var(--text)">{`▸ ${next}`}</text>
              ) : null;
            }}
          />
        </svg>
        <div className="absolute text-xs text-text-muted" style={{ left: MARGIN, bottom: MARGIN - 8 }}>
          {sheet.next.size > 0 ? t('print_foot_more') : t('print_foot')}
        </div>
      </PaperPage>
    );
  };

  /** Every page as a JPEG, drawn one at a time off screen. */
  const capturePages = async (): Promise<string[]> => {
    const { toJpeg } = await import('html-to-image');
    const urls: string[] = [];
    for (let i = 0; i < pages; i++) {
      setBusy({ done: i, total: pages });
      setRenderIndex(i);
      // Two frames: React draws the page, then the browser lays it out.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const el = renderRef.current?.firstElementChild as HTMLElement | null;
      if (!el) throw new Error('Print page not mounted');
      urls.push(await toJpeg(el, { quality: 0.92, pixelRatio: PIXEL_RATIO, width: pageW, height: pageH, backgroundColor: '#ffffff' }));
    }
    return urls;
  };
  const [renderIndex, setRenderIndex] = useState<number | null>(null);

  const run = async (to: 'pdf' | 'print') => {
    setFailed(false);
    try {
      const urls = await capturePages();
      setBusy({ done: pages, total: pages });
      const name = `${chart === 'pedigree' ? 'pedigree' : 'family_tree'}_${root.id}`;
      if (to === 'pdf') {
        const pdf = jpegPdf(urls.map((u) => ({ jpeg: dataUrlBytes(u), width: pageW * PIXEL_RATIO, height: pageH * PIXEL_RATIO })), [wPt, hPt]);
        const blob = new Blob([pdf as BlobPart], { type: 'application/pdf' });
        const href = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = `${name}.pdf`;
        link.href = href;
        link.click();
        setTimeout(() => URL.revokeObjectURL(href), 10_000);
      } else {
        printPictures(urls, wPt, hPt);
      }
      onClose();
    } catch (error) {
      console.error('Failed to make the printed pages:', error);
      setFailed(true);
    } finally {
      setBusy(null);
      setRenderIndex(null);
    }
  };

  const scale = PREVIEW_W / pageW;
  const waitingForView = chart === 'view' && !viewImage;
  const seg = (label: string, value: string, options: { v: string; l: string }[], onChange: (v: string) => void) => (
    <div>
      <div className="eyebrow mb-2">{label}</div>
      <SegmentedControl fullWidth aria-label={label} value={value} options={options} onChange={onChange} disabled={busy != null} />
    </div>
  );

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} size="wide" centred labelledBy={titleId} disableClose={busy != null}>
      <div className="rounded-panel bg-card shadow-xl">
        <DialogHeader className="px-6 pt-5 pb-3" title={t('print_title')} titleId={titleId} onClose={onClose} closeDisabled={busy != null} />
        <div className="flex flex-col md:flex-row gap-6 px-6 pb-5">
          <div className="flex flex-col gap-4 md:w-[300px] shrink-0">
            {view && seg(t('chart'), chart, [{ v: 'pedigree', l: t('chart_pedigree') }, { v: 'view', l: view.label }], (v) => setChart(v as Chart))}
            {seg(t('print_paper'), paper, PAPER_SIZES.map((v) => ({ v, l: t(`print_paper_${v}`) })), (v) => setPaper(v as PaperSize))}
            {seg(t('print_orientation'), landscape ? 'landscape' : 'portrait',
              [{ v: 'landscape', l: t('print_landscape') }, { v: 'portrait', l: t('print_portrait') }], (v) => setLandscape(v === 'landscape'))}
            {chart === 'pedigree' && (
              <>
                {seg(t('print_per_page'), String(perPage), PEDIGREE_PAGE_GENERATIONS.map((g) => ({ v: String(g), l: String(g) })), (v) => setPerPage(Number(v)))}
                <DisplaySwitch label={t('print_continuation')} checked={continuation} onChange={setContinuation} />
                <p className="m-0 -mt-2 text-xs text-text-muted">
                  {continuation ? t('print_pages', { count: sheets.length }) : t('print_one_page')}
                  {truncated ? ` ${t('print_truncated', { max: sheets.length })}` : ''}
                </p>
              </>
            )}
            <DisplaySwitch label={t('print_title_block')} checked={titleBlock} onChange={setTitleBlock} />
            {chart === 'pedigree' && <DisplaySwitch label={t('print_places')} checked={places} onChange={setPlaces} />}
            {failed && <p role="alert" className="m-0 text-sm text-error">{t('export_failed')}</p>}
            <div className="flex flex-wrap justify-end gap-2 mt-auto pt-2">
              <Button variant="ghost" size="md" onClick={onClose} disabled={busy != null}>{t('print_cancel')}</Button>
              <Button variant="outline" size="md" onClick={() => void run('print')} disabled={busy != null || waitingForView}>{t('print_print')}</Button>
              <Button variant="primary" size="md" onClick={() => void run('pdf')} disabled={busy != null || waitingForView}>
                {busy ? t('print_making', { done: Math.min(busy.done + 1, busy.total), total: busy.total }) : t('print_save_pdf')}
              </Button>
            </div>
          </div>
          <div className="flex-1 min-w-0 flex flex-col items-center gap-2">
            <div className="rounded-sm border border-border shadow-sm overflow-hidden bg-white" style={{ width: PREVIEW_W, height: pageH * scale }} aria-hidden="true">
              <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', width: pageW, height: pageH }}>
                {waitingForView ? <PaperPage width={pageW} height={pageH} /> : renderPage(page)}
              </div>
            </div>
            <div className="flex items-center gap-2 text-meta text-text-muted">
              <Button variant="ghost" size="sm" aria-label={t('print_prev')} disabled={page === 0} onClick={() => setPage((p) => p - 1)} icon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />} />
              <span aria-live="polite">{t('print_page_of', { n: page + 1, total: pages })}</span>
              <Button variant="ghost" size="sm" aria-label={t('print_next')} disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} icon={<ChevronRight className="w-4 h-4" aria-hidden="true" />} />
            </div>
          </div>
        </div>
      </div>
      {/* The page being made into a picture, full size and off screen. */}
      {renderIndex != null && createPortal(
        <div ref={renderRef} aria-hidden="true" className="fixed -left-[100000px] top-0 pointer-events-none">
          {renderPage(renderIndex)}
        </div>,
        document.body,
      )}
    </Modal>
  );
}

function PaperPage({ width, height, children }: { width: number; height: number; children?: React.ReactNode }) {
  return <div style={{ ...PAPER_STYLE, position: 'relative', width, height, overflow: 'hidden', fontFamily: 'var(--font-sans)' }}>{children}</div>;
}

function TitleBlock({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="absolute" style={{ left: MARGIN, top: MARGIN - 6, right: MARGIN }}>
      <div className="title-dialog text-text">{title}</div>
      <div className="text-meta text-text-muted mt-1">{sub}</div>
    </div>
  );
}

/**
 * The pages to the browser's print dialog: one picture a page, the page size set
 * to match. A copy goes straight into the body (as the case report's print does),
 * and leaves when the dialog closes.
 */
function printPictures(urls: string[], wPt: number, hPt: number) {
  const root = document.createElement('div');
  root.className = 'tree-print';
  const pictures: HTMLImageElement[] = [];
  const style = document.createElement('style');
  style.textContent = `@page { size: ${wPt}pt ${hPt}pt; margin: 0; }`;
  for (const url of urls) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.style.width = `${wPt}pt`;
    img.style.height = `${hPt}pt`;
    root.appendChild(img);
    pictures.push(img);
  }
  document.head.appendChild(style);
  document.body.appendChild(root);
  const done = () => {
    root.remove();
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  // Every picture decoded first, so no page prints blank.
  void Promise.all(pictures.map((img) => img.decode().catch(() => {}))).then(() => window.print());
}
