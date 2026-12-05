'use client';

import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { fitText } from '@/lib/tree/fan';
import { fitPedigreeBox, layoutPedigree, PED_FACT_GAP, PED_LINE_STEP, PED_NAME_TOP, type PedigreeBox, type PedigreeBoxes, type PedigreeLayout } from '@/lib/tree/pedigree';
import { formatDateForDisplay } from '@/lib/date-utils';
import { useLanguage } from '@/app/components/LanguageProvider';
import { useDateQualifierWords } from '@/app/components/date-input/aliases';
import { marriageKey, type PedigreeFactsLookup } from '@/app/tree/usePedigreeFacts';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { useChartViewport } from './useChartViewport';
import { ZoomButtons } from '@/app/components/ZoomButtons';
import { usePersonMenuGestures, type PersonMenuRequest } from './usePersonMenuGestures';
import type { GapTarget, TreeLifespan, TreeNode } from './types';

const DASH = '–';
const NAME_SIZE = 12.5;
const LINE_SIZE = 10.5;
const PAD = 10;

export interface PedigreeChartHandle {
  /** The whole chart at zoom 1 as a JPEG data URL (the bar's Image export). */
  exportJpeg: () => Promise<string>;
}

/** A box's words: the name, then its lines, then the link word when there is one. */
export interface PedigreeBoxText { name: string; lines: string[]; link: string | null; label: string }

/**
 * The words in each box (#410 B1), shared by the screen and the printed charts.
 * A full box: b./m./d. with date and place (marriage on the first parent's box);
 * a compact box: years, and the birthplace when places show. Without the facts
 * yet, every box shows its years.
 */
export function usePedigreeText(facts: PedigreeFactsLookup | null, opts: { places: boolean; boxes: PedigreeBoxes }) {
  const t = useTranslations('treeView');
  const tl = useTranslations('lifespan');
  const { language } = useLanguage();
  const dateWords = useDateQualifierWords();
  const lifespanText = (l: TreeLifespan | undefined): string => {
    if (!l) return '';
    if (l.birth && l.death) return `${l.birth}${DASH}${l.death}`;
    if (l.birth) return l.deceased ? `${l.birth}${DASH}?` : tl('born_year', { year: l.birth });
    if (l.death) return tl('died_year', { year: l.death });
    return '';
  };
  const event = (date: string | null | undefined, place: string | null | undefined) =>
    [formatDateForDisplay(date, language, dateWords), opts.places ? place ?? '' : ''].filter(Boolean).join(' · ');
  const linkWord = (link: PedigreeBox['link']) => (link ? t(`fan_link_${link.toLowerCase() as 'adoption' | 'foster' | 'step' | 'guardian'}`) : null);

  return (box: PedigreeBox, partner: TreeNode | null): PedigreeBoxText => {
    const person = box.person!;
    const f = facts?.people.get(person.id);
    const years = lifespanText(person.lifespan);
    const link = linkWord(box.link);
    let lines: string[];
    if (!box.compact && f) {
      const married = partner && box.n % 2 === 0 ? facts?.marriages.get(marriageKey(person.id, partner.id)) : undefined;
      const born = event(f.birthDate, f.birthPlace);
      const mar = married ? event(married.date, married.place) : '';
      const died = event(f.deathDate, f.deathPlace);
      lines = [
        born ? t('pedigree_born', { text: born }) : '',
        mar ? t('pedigree_married', { text: mar }) : '',
        died ? t('pedigree_died', { text: died }) : '',
      ].filter(Boolean);
      if (lines.length === 0 && years) lines = [years];
    } else {
      const place = opts.boxes === 'full' && opts.places ? f?.birthPlace : null;
      lines = [[years, place].filter(Boolean).join(' · ')].filter(Boolean);
    }
    const label = [person.name, ...lines, link, person.repeat ? t('repeat_pill') : null].filter(Boolean).join(', ');
    return { name: person.name, lines, link, label };
  };
}

export interface PedigreeDrawingProps {
  layout: PedigreeLayout;
  text: (box: PedigreeBox, partner: TreeNode | null) => PedigreeBoxText;
  numbers: boolean;
  /** Beside an outer box whose line goes on: the screen's › button, or a printed chart's "▸ 4". */
  more?: (box: PedigreeBox) => React.ReactNode;
  selectedId?: number | null;
  /** Leave out the empty places (a picture or a printed chart). */
  hideGaps?: boolean;
  /** `click` is false for Enter or Space, which a finished drag mustn't swallow. */
  onBox?: (box: PedigreeBox, el: SVGElement, click: boolean) => void;
  onBoxDouble?: (box: PedigreeBox) => void;
  onBoxHover?: (box: PedigreeBox | null, e?: React.PointerEvent | React.FocusEvent) => void;
}

/** The chart's boxes and lines, in chart units. No pan or zoom: the caller places it. */
export function PedigreeDrawing({ layout, text, numbers, more, selectedId = null, hideGaps = false, onBox, onBoxDouble, onBoxHover }: PedigreeDrawingProps) {
  const t = useTranslations('treeView');
  const byN = useMemo(() => new Map(layout.boxes.map((b) => [b.n, b])), [layout]);
  const interactive = onBox != null;
  return (
    <g>
      {layout.edges.map((e, i) => (
        <path key={i} d={e.d} fill="none" stroke="var(--color-tree-edge)" strokeWidth={1.4} strokeDasharray={e.dashed ? '5 4' : undefined}
          vectorEffect="non-scaling-stroke" pointerEvents="none" />
      ))}
      {layout.boxes.map((laid) => {
        if (!laid.person) {
          if (hideGaps) return null;
          const b = laid;
          const cx = b.x + b.w / 2;
          const cy = b.y + b.h / 2;
          return (
            <g key={b.n} className="fan-gap">
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={6} fill="transparent" stroke="var(--text-muted)" strokeWidth={1.2} strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke" className="fan-seg fan-gap__seg cursor-pointer outline-none"
                role={interactive ? 'button' : undefined} tabIndex={interactive ? 0 : undefined}
                aria-label={interactive ? t('add_parent_for', { name: b.childName ?? t('this_person') }) : undefined}
                data-pedigree-gap={b.n}
                onClick={(e) => { e.stopPropagation(); onBox?.(b, e.currentTarget, true); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBox?.(b, e.currentTarget, false); } }}
              />
              <path className="fan-gap__plus" d={`M${cx - 6},${cy}h12M${cx},${cy - 6}v12`} stroke="var(--color-text)" strokeWidth={1.6} strokeLinecap="round" pointerEvents="none" />
            </g>
          );
        }
        const partner = laid.n % 2 === 0 ? byN.get(laid.n + 1)?.person ?? null : null;
        const words = text(laid, partner);
        // A phone's narrow box takes a smaller name.
        const nameSize = laid.w < 150 ? 11 : NAME_SIZE;
        const room = laid.w - 2 * PAD - (numbers ? (laid.n > 9 ? 16 : 10) : 0);
        // A long name or fact goes on two lines where the box has room to grow (about its centre, so the lines still meet it).
        const fit = fitPedigreeBox(laid, words, { nameSize, nameRoom: room, lineSize: LINE_SIZE, lineRoom: laid.w - 2 * PAD });
        const person = laid.person;
        const b = { ...laid, person, y: fit.y, h: fit.h };
        const factTop = b.y + PED_NAME_TOP + PED_LINE_STEP * (fit.name.length - 1) + PED_FACT_GAP;
        const factLines = fit.lines.flat();
        const selected = b.person.id === selectedId;
        return (
          <g key={b.n} className={b.person.repeat ? 'opacity-60' : undefined}>
            <rect
              x={b.x} y={b.y} width={b.w} height={b.h} rx={6}
              fill="var(--card)" stroke={b.link ? 'var(--text-muted)' : 'var(--border)'} strokeWidth={1.2} strokeDasharray={b.link ? '5 3' : undefined}
              vectorEffect="non-scaling-stroke"
              {...(interactive ? {
                role: 'button', tabIndex: 0, 'aria-label': words.label, 'aria-pressed': selected,
                className: 'fan-seg cursor-pointer outline-none',
                'data-person-id': b.person.id,
                onClick: (e: React.MouseEvent<SVGRectElement>) => { e.stopPropagation(); onBox?.(b, e.currentTarget, true); },
                onDoubleClick: (e: React.MouseEvent) => { e.stopPropagation(); onBoxDouble?.(b); },
                onKeyDown: (e: React.KeyboardEvent<SVGRectElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBox?.(b, e.currentTarget, false); } },
                onPointerMove: (e: React.PointerEvent) => onBoxHover?.(b, e),
                onPointerLeave: () => onBoxHover?.(null),
                onFocus: (e: React.FocusEvent<SVGRectElement>) => { if (e.currentTarget.matches(':focus-visible')) onBoxHover?.(b, e); },
                onBlur: () => onBoxHover?.(null),
              } : {})}
            />
            {fit.name.map((line, i) => (
              <text key={`n${i}`} x={b.x + PAD} y={b.y + PED_NAME_TOP + PED_LINE_STEP * i} fontSize={nameSize} fontWeight={600} fill="var(--text)" pointerEvents="none">
                {line}
              </text>
            ))}
            {factLines.map((line, i) => (
              <text key={i} x={b.x + PAD} y={factTop + PED_LINE_STEP * i} fontSize={LINE_SIZE} fill="var(--text-muted)" pointerEvents="none">
                {line}
              </text>
            ))}
            {words.link && (
              <text x={b.x + PAD} y={b.y + b.h - 8} fontSize={9.5} fontWeight={600} letterSpacing={0.4} fill="var(--text-muted)" pointerEvents="none">
                {fitText(words.link, b.w - 2 * PAD, 9.5)}
              </text>
            )}
            {numbers && (
              <text x={b.x + b.w - 8} y={b.y + 15} textAnchor="end" className="date-mono" fontSize={9.5} fill="var(--text-muted)" pointerEvents="none">{b.n}</text>
            )}
            {selected && <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={6} fill="none" stroke="var(--primary)" strokeWidth={2.5} pointerEvents="none" vectorEffect="non-scaling-stroke" />}
            {b.more && more?.(b)}
          </g>
        );
      })}
    </g>
  );
}

/**
 * The pedigree chart (#410): the ancestors tree as boxes, the start person on the
 * left. Same data and root as the Ancestors tree and the fan. A click selects (the
 * person panel opens), a double-click re-centres; the › beside an outer box steps
 * the chart back to that person. Drag pans, the wheel and a pinch zoom.
 */
const PedigreeChart = forwardRef<PedigreeChartHandle, {
  tree: TreeNode;
  generations: number;
  boxes: PedigreeBoxes;
  numbers: boolean;
  /** Draw empty places for unknown parents (people who can add a parent only). */
  gaps: boolean;
  facts: PedigreeFactsLookup | null;
  selectedId: number | null;
  onSelect: (personId: number) => void;
  onRecentre: (personId: number) => void;
  onPersonMenu?: (req: PersonMenuRequest) => void;
  onAddParent?: (gap: GapTarget, anchor: SVGElement) => void;
  onBackgroundClick?: () => void;
  fitVersion: number;
}>(function PedigreeChart({ tree, generations, boxes, numbers, gaps, facts, selectedId, onSelect, onRecentre, onPersonMenu, onAddParent, onBackgroundClick, fitVersion }, ref) {
  const t = useTranslations('treeView');
  // A phone shows names and years in narrower boxes (#410 V1), whatever Display says.
  const phone = useIsMobile();
  const layout = useMemo(() => layoutPedigree(tree, { generations, boxes, gaps: gaps && !!onAddParent, phone }), [tree, generations, boxes, gaps, onAddParent, phone]);
  const bounds = useMemo(() => {
    const pad = 24;
    const b = layout.bounds;
    // Room on the right for the › markers.
    return { x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad + 20, height: b.height + 2 * pad };
  }, [layout]);
  const { wrapRef, view, setView, fit, zoomAt, onPointerDown, moved } = useChartViewport(bounds, fitVersion);
  const text = usePedigreeText(facts, { places: !phone, boxes });
  const [tip, setTip] = useState<{ box: PedigreeBox; x: number; y: number } | null>(null);
  const [exporting, setExporting] = useState(false);
  const menuGestures = usePersonMenuGestures(onPersonMenu);
  const svgRef = useRef<SVGSVGElement>(null);

  useImperativeHandle(ref, () => ({
    exportJpeg: async () => {
      const el = wrapRef.current;
      if (!el) throw new Error('Pedigree chart not mounted');
      const width = Math.ceil(bounds.width);
      const height = Math.ceil(bounds.height);
      const saved = { width: el.style.width, height: el.style.height };
      setTip(null);
      try {
        setExporting(true);
        el.style.width = `${width}px`;
        el.style.height = `${height}px`;
        setView({ k: 1, x: -bounds.x, y: -bounds.y });
        await new Promise((resolve) => setTimeout(resolve, 300));
        const { toJpeg } = await import('html-to-image');
        return await toJpeg(el, {
          quality: 0.95,
          backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim() || '#f3f4f6',
          pixelRatio: 2,
          width,
          height,
          filter: (node) => !(node instanceof Element && node.matches('[data-fan-controls]')),
        });
      } finally {
        setExporting(false);
        el.style.width = saved.width;
        el.style.height = saved.height;
        fit();
      }
    },
  }), [bounds, fit, setView, wrapRef]);

  const activate = (b: PedigreeBox, el: SVGElement, click: boolean) => {
    if (click && moved.current) return;
    if (b.person) onSelect(b.person.id);
    else if (onAddParent && b.childId != null && b.slot != null) onAddParent({ childId: b.childId, slot: b.slot, childName: b.childName ?? '' }, el);
  };
  const hover = (b: PedigreeBox | null, e?: React.PointerEvent | React.FocusEvent) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!b || !rect || !view) { setTip(null); return; }
    if (e && 'pointerType' in e) {
      if (e.pointerType !== 'mouse') return;
      setTip({ box: b, x: e.clientX - rect.left, y: e.clientY - rect.top });
    } else setTip({ box: b, x: view.x + (b.x + b.w) * view.k, y: view.y + b.y * view.k });
  };
  const tipWords = tip?.box.person ? text(tip.box, null) : null;

  return (
    <div
      ref={wrapRef}
      className="pedigree-chart relative w-full h-full overflow-hidden select-none touch-none bg-surface"
      onPointerDown={onPointerDown}
      onClick={(e) => { if ((e.target === e.currentTarget || e.target === svgRef.current) && !moved.current) onBackgroundClick?.(); }}
    >
      <svg
        ref={svgRef}
        className="block w-full h-full"
        role="group"
        aria-label={t('pedigree_aria', { name: tree.name })}
        {...menuGestures}
        onContextMenu={(e) => { setTip(null); menuGestures.onContextMenu(e); }}
        onPointerLeave={() => setTip(null)}
      >
        {view && (
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            <PedigreeDrawing
              layout={layout}
              text={text}
              numbers={numbers}
              selectedId={selectedId}
              hideGaps={exporting}
              onBox={activate}
              onBoxDouble={(b) => { if (b.person && b.n > 1) onRecentre(b.person.id); }}
              onBoxHover={hover}
              more={(b) => exporting ? null : (
                <g
                  role="button" tabIndex={0} aria-label={t('pedigree_step_back', { name: b.person!.name })}
                  className="cursor-pointer outline-none fan-seg"
                  onClick={(e) => { e.stopPropagation(); if (!moved.current) onRecentre(b.person!.id); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRecentre(b.person!.id); } }}
                >
                  <title>{t('pedigree_step_back', { name: b.person!.name })}</title>
                  <rect x={b.x + b.w + 2} y={b.y + b.h / 2 - 14} width={24} height={28} rx={6} fill="transparent" />
                  <path d={`M${b.x + b.w + 10},${b.y + b.h / 2 - 6}l6,6l-6,6`} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                </g>
              )}
            />
          </g>
        )}
      </svg>

      {tip && tip.box.person && tipWords && (
        <div
          role="presentation"
          data-fan-controls="" className="dark-island pointer-events-none absolute z-10 rounded-md px-2.5 py-1.5 text-meta shadow-md bg-[color:var(--color-hero-bg)] text-[color:var(--color-text)] whitespace-nowrap"
          style={{ left: tip.x + 14, top: tip.y + 14 }}
        >
          <div className="font-semibold">{tipWords.name}</div>
          {[...tipWords.lines, tipWords.link, tip.box.person.repeat ? t('repeat_pill') : null].filter(Boolean).map((line, i) => <div key={`${i}-${line}`}>{line}</div>)}
          {tip.box.n > 1 && <div className="opacity-75">{t('fan_recentre_hint')}</div>}
        </div>
      )}

      <ZoomButtons labels={{ in: t('zoom_in'), out: t('zoom_out'), fit: t('zoom_fit') }} onZoomIn={() => zoomAt(1.25)} onZoomOut={() => zoomAt(0.8)} onFit={fit} />
    </div>
  );
});

export default PedigreeChart;
