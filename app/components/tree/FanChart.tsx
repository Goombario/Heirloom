'use client';

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Maximize2, Minus, Plus } from '@/lib/icons';
import {
  centreNameLines, FAN_CURVED_GENERATIONS, FAN_SURNAME_GENERATION, FAN_THREE_LINE_GENERATION, fanBounds, fitText, labelArc, labelPlacement, labelRoom, layoutFan, lineTint, segmentPath, splitName,
  FAN_RESEARCH_COLOURS, type FanColour, type FanShape, type FanSlot,
} from '@/lib/tree/fan';
import {
  bucketFill, bucketId, fanBucket, ruleNameArgs, keyBuckets, researchKinds, topCountries,
  type FanBucket, type FanCheckSummary, type FanResearchKind, type FanResearchView,
} from '@/lib/tree/fan-views';
import type { FanPersonFacts } from '@/lib/data/types';
import { HG_PILL_H, type HourglassCard, type HourglassLayout } from '@/lib/tree/hourglass';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { FanKey, FanSymbol, type FanKeyRow } from './FanKey';
import PersonAvatar from '@/app/components/PersonAvatar';
import { initialsFromName } from '@/lib/utils/initials';
import type { GapTarget, TreeLifespan, TreeNode } from './types';
import { usePersonMenuGestures, type PersonMenuRequest } from './usePersonMenuGestures';

const DASH = '–';
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
/** The centre person's photo, name and years (#376 follow-up): sizes in fan units. */
const CENTRE_PHOTO = 40;
const CENTRE_GAP = 6;
const CENTRE_NAME = 14;
const CENTRE_NAME_LH = 17;
const CENTRE_YEARS_LH = 15;
/** The saved picture's heading band and narrowest width with a key (#394). */
const EXPORT_HEAD = 56;
const EXPORT_MIN_WIDTH = 520;
/** The key's height in the picture: two columns of rows under a two-line title. */
const exportKeyHeight = (rows: number) => 64 + Math.ceil(rows / 2) * 20;

interface SegmentMarkValue { kind?: FanResearchKind; count?: number }

interface View { x: number; y: number; k: number }

export interface FanChartHandle {
  /** The whole fan at zoom 1 as a JPEG data URL (the bar's Export, #376 E1). */
  exportJpeg: () => Promise<string>;
}

/**
 * The fan chart (#376): the ancestors tree as rings around one person. Same data
 * and root as the Ancestors tree. A click selects (the person panel opens), a
 * double-click re-centres the fan on that person, Enter on a focused segment
 * selects. Drag pans, the wheel and a pinch zoom, the corner buttons zoom and fit.
 */
const FanChart = forwardRef<FanChartHandle, {
  tree: TreeNode;
  shape: FanShape;
  generations: number;
  colour: FanColour;
  showYears: boolean;
  /** The half fan's sweep in degrees, from Display's Angle (absent = 180). */
  halfSweep?: number;
  /** Draw empty slots for unknown parents (people who can add a parent only). */
  gaps: boolean;
  selectedId: number | null;
  onSelect: (personId: number) => void;
  onRecentre: (personId: number) => void;
  /** A person segment's menu, as on the tree's cards: right-click, the context-menu key, a long press. */
  onPersonMenu?: (req: PersonMenuRequest) => void;
  onAddParent?: (gap: GapTarget, anchor: SVGElement) => void;
  onBackgroundClick?: () => void;
  /** Bumped to put the fan back in the middle at the fitted size. */
  fitVersion: number;
  treeId?: number | null;
  /** The research views' per-person lookup (#394); null while loading or for the looks. */
  facts?: Map<number, FanPersonFacts> | null;
  /** Research helps: each person's open data-check problems. */
  checks?: Map<number, FanCheckSummary> | null;
  /** Colourblind mode: symbols and counts on the segments (#394). */
  colorblind?: boolean;
  /** The hourglass (#409): the descendants laid out under the centre person. */
  below?: HourglassLayout | null;
}>(function FanChart({ tree, shape, generations, colour, showYears, halfSweep, gaps, selectedId, onSelect, onRecentre, onPersonMenu, onAddParent, onBackgroundClick, fitVersion, treeId, facts = null, checks = null, colorblind = false, below = null }, ref) {
  const t = useTranslations('treeView');
  const tl = useTranslations('lifespan');
  const tChecks = useTranslations('dataChecks');
  const locale = useLocale();
  const phone = useIsMobile();
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const layout = useMemo(() => layoutFan(tree, { generations, shape, halfSweep, gaps: gaps && !!onAddParent }), [tree, generations, shape, halfSweep, gaps, onAddParent]);
  // The hourglass's lower half widens and lengthens the picture (#409).
  const bounds = useMemo(() => {
    const fb = fanBounds(layout);
    const hb = below?.bounds;
    if (!hb) return fb;
    const pad = 24;
    const x0 = Math.min(fb.x, hb.x - pad);
    const x1 = Math.max(fb.x + fb.width, hb.x + hb.width + pad);
    const y1 = Math.max(fb.y + fb.height, hb.y + hb.height + pad);
    return { x: x0, y: fb.y, width: x1 - x0, height: y1 - fb.y };
  }, [layout, below]);
  const [view, setView] = useState<View | null>(null);
  const [tip, setTip] = useState<{ slot?: FanSlot; card?: HourglassCard; x: number; y: number } | null>(null);

  // A research view (#394): each segment's bucket, the key's rows and the picked-out row.
  const research: FanResearchView | null = (FAN_RESEARCH_COLOURS as readonly string[]).includes(colour) ? colour as FanResearchView : null;
  const people = useMemo(() => layout.slots.filter((s) => s.person && !s.person.repeat), [layout]);
  const countries = useMemo(
    () => (research === 'country' && facts ? topCountries(people.map((s) => facts.get(s.person!.id))) : []),
    [research, facts, people],
  );
  const bucketOf = useCallback((s: FanSlot): FanBucket | null => {
    if (!research || !s.person || !facts) return null;
    return fanBucket(research, facts.get(s.person.id), { countries, checks: checks?.get(s.person.id) });
  }, [research, facts, countries, checks]);
  const [hotRow, setHotRow] = useState<string | null>(null);
  const [pinnedRow, setPinnedRow] = useState<string | null>(null);
  useEffect(() => { setHotRow(null); setPinnedRow(null); }, [colour]);
  const activeRow = hotRow ?? pinnedRow;
  const keyRows = useMemo((): FanKeyRow[] => {
    if (!research || !facts) return [];
    const counts = new Map<string, number>();
    for (const s of people) { const b = bucketOf(s); if (b) counts.set(bucketId(b), (counts.get(bucketId(b)) ?? 0) + 1); }
    return keyBuckets(research, countries)
      .map((b) => ({ id: bucketId(b), label: bucketLabel(b), fill: bucketFill(b), count: counts.get(bucketId(b)) ?? 0, kind: b.view === 'research' && b.key !== 'none' ? b.key : undefined }))
      // Other shows only when some country falls in it.
      .filter((r) => !(r.id === 'country:other' && r.count === 0));
    // bucketLabel reads only translations, stable for a render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [research, facts, people, bucketOf, countries]);
  const [exporting, setExporting] = useState(false);
  const keyRef = useRef<HTMLDivElement>(null);


  // Fit: the whole fan in the window, centred, never blown up past 1.4×.
  const fit = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    const k = Math.min(1.4, (w - 24) / bounds.width, (h - 24) / bounds.height);
    setView({ k, x: w / 2 - (bounds.x + bounds.width / 2) * k, y: h / 2 - (bounds.y + bounds.height / 2) * k });
  }, [bounds]);
  useLayoutEffect(() => { fit(); }, [fit, fitVersion]);

  // Export: the wrapper grows to the whole fan at zoom 1 for the capture, then
  // goes back to its size and the fitted view, whether or not the capture worked.
  useImperativeHandle(ref, () => ({
    exportJpeg: async () => {
      const el = wrapRef.current;
      if (!el) throw new Error('Fan chart not mounted');
      // A research view's picture adds a heading and the key below the fan (#394).
      const withKey = research != null && keyRows.length > 0;
      const head = withKey ? EXPORT_HEAD : 0;
      const keyH = withKey ? exportKeyHeight(keyRows.length) : 0;
      const width = Math.ceil(Math.max(bounds.width, withKey ? EXPORT_MIN_WIDTH : 0));
      const height = Math.ceil(bounds.height + head + keyH);
      const saved = { width: el.style.width, height: el.style.height };
      setTip(null);
      setHotRow(null);
      try {
        setExporting(true);
        el.style.width = `${width}px`;
        el.style.height = `${height}px`;
        setView({ k: 1, x: (width - bounds.width) / 2 - bounds.x, y: head - bounds.y });
        await new Promise((resolve) => setTimeout(resolve, 300));
        const { toJpeg } = await import('html-to-image');
        return await toJpeg(el, {
          quality: 0.95,
          backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim() || '#f3f4f6',
          pixelRatio: 2,
          width,
          height,
          // Leave out the controls and tip, and the empty slots: an "add a parent" button means nothing in a picture.
          filter: (node) => !(node instanceof Element && node.matches('[data-fan-controls], .fan-gap')),
        });
      } finally {
        setExporting(false);
        el.style.width = saved.width;
        el.style.height = saved.height;
        fit();
      }
    },
  }), [bounds, fit, research, keyRows.length]);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    setView((v) => {
      const el = wrapRef.current;
      if (!v || !el) return v;
      const px = cx ?? el.clientWidth / 2;
      const py = cy ?? el.clientHeight / 2;
      const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * factor));
      const r = k / v.k;
      return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
    });
  }, []);

  // Wheel zoom (non-passive, so the page doesn't scroll).
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Drag to pan, two fingers to pinch. A press that moved is not a click. One set
  // of window listeners serves every pointer that is down, so a pinch's moves are
  // handled once each.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const pressStart = useRef({ x: 0, y: 0 });
  const onWindowMove = useRef<(ev: PointerEvent) => void>(() => {});
  onWindowMove.current = (ev: PointerEvent) => {
    const prev = pointers.current.get(ev.pointerId);
    if (!prev) return;
    const others = [...pointers.current.entries()].filter(([id]) => id !== ev.pointerId);
    if (others.length > 0) {
      const other = others[0][1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(ev.clientX - other.x, ev.clientY - other.y);
      const rect = wrapRef.current?.getBoundingClientRect();
      if (rect && before > 0) zoomAt(after / before, (ev.clientX + other.x) / 2 - rect.left, (ev.clientY + other.y) / 2 - rect.top);
      moved.current = true;
    } else {
      if (!moved.current && Math.hypot(ev.clientX - pressStart.current.x, ev.clientY - pressStart.current.y) < 5) return;
      moved.current = true;
      const dx = ev.clientX - prev.x;
      const dy = ev.clientY - prev.y;
      setView((v) => (v ? { ...v, x: v.x + dx, y: v.y + dy } : v));
    }
    pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  };
  const listeners = useMemo(() => {
    const move = (ev: PointerEvent) => onWindowMove.current(ev);
    const up = (ev: PointerEvent) => {
      pointers.current.delete(ev.pointerId);
      if (pointers.current.size > 0) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    return { move, up };
  }, []);
  useEffect(() => () => {
    window.removeEventListener('pointermove', listeners.move);
    window.removeEventListener('pointerup', listeners.up);
    window.removeEventListener('pointercancel', listeners.up);
  }, [listeners]);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (pointers.current.size === 0) {
      moved.current = false;
      pressStart.current = { x: e.clientX, y: e.clientY };
      window.addEventListener('pointermove', listeners.move);
      window.addEventListener('pointerup', listeners.up);
      window.addEventListener('pointercancel', listeners.up);
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const lifespanText = (l: TreeLifespan | undefined): string => {
    if (!l) return '';
    if (l.birth && l.death) return `${l.birth}${DASH}${l.death}`;
    if (l.birth) return l.deceased ? `${l.birth}${DASH}?` : tl('born_year', { year: l.birth });
    if (l.death) return tl('died_year', { year: l.death });
    return '';
  };
  /** A partner pill's words (#409): "with David Marsh · m. 1975". */
  const pillWords = (partner: { name: string; marriageYear?: number }) => (partner.marriageYear
    ? t('hourglass_with_married', { name: partner.name, year: partner.marriageYear })
    : t('hourglass_with', { name: partner.name }));
  const linkWord = (link: FanSlot['link']) => (link ? t(`fan_link_${link.toLowerCase() as 'adoption' | 'foster' | 'step' | 'guardian'}`) : null);
  const slotLabel = (s: FanSlot): string => {
    if (!s.person) return t('add_parent_for', { name: s.childName ?? t('this_person') });
    return [s.person.name, lifespanText(s.person.lifespan), linkWord(s.link), s.person.repeat ? t('repeat_pill') : null, ...valueLines(s.person)]
      .filter(Boolean).join(', ');
  };

  function bucketLabel(b: FanBucket): string {
    switch (b.view) {
      case 'country': return b.key === 'other' ? t('fan_key_country_other') : b.key === 'none' ? t('fan_key_country_none') : countries[b.key];
      case 'sourcing': return t(`fan_key_sourcing_${b.key}`);
      case 'photos':
      case 'notes': return t(`fan_key_count_${b.key}`);
      case 'research': return t(`fan_key_research_${b.key}`);
    }
  }
  /** The value the current view shows for a person, as tip lines (colour is never the only cue). */
  const valueLines = (person: FanSlot['person']): string[] => {
    if (!research || !person || !facts) return [];
    const f = facts.get(person.id);
    if (!f) return [];
    switch (research) {
      case 'country': return [f.country ? t('fan_tip_born_in', { place: f.birthPlace ?? f.country }) : t('fan_tip_no_country')];
      case 'sourcing': return [t('fan_tip_sourced', { sourced: f.sourcedFacts, total: f.totalFacts })];
      case 'photos': return [t('fan_tip_photos', { count: f.photos })];
      case 'notes': return [t('fan_tip_notes', { count: f.notes })];
      case 'research': {
        const c = checks?.get(person.id);
        const lines = (c?.entries ?? []).map((e) => t(e.kind === 'impossible' ? 'fan_tip_problem' : 'fan_tip_look', { rule: tChecks(`rule_${e.rule}` as 'rule_death_before_birth', ruleNameArgs(e)) }));
        for (const k of f.openCases) lines.push(t('fan_tip_case', { title: k.title }));
        if (f.noParents) lines.push(t('fan_key_research_parents'));
        return lines.length ? lines : [t('fan_key_research_none')];
      }
    }
  };

  /** Colourblind mode's mark on a segment: the Research helps symbol, or the photo or note count. */
  const segmentMark = (s: FanSlot, b: FanBucket, f: FanPersonFacts | undefined): SegmentMarkValue | null => {
    if (b.view === 'research') {
      const kind = researchKinds(f, checks?.get(s.person!.id))[0];
      return kind ? { kind } : null;
    }
    if (b.view === 'photos' && f && f.photos > 0) return { count: f.photos };
    if (b.view === 'notes' && f && f.notes > 0) return { count: f.notes };
    return null;
  };

  const showTip = (slot: FanSlot, x: number, y: number) => setTip({ slot, x, y });
  const cardTipAtPointer = (card: HourglassCard, e: React.PointerEvent) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || e.pointerType !== 'mouse') return;
    setTip({ card, x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  const cardTipAt = (card: HourglassCard) => { if (view) setTip({ card, x: view.x + (card.x + card.w / 2) * view.k, y: view.y + card.y * view.k }); };
  const cardLabel = (c: HourglassCard) => [c.person.name, lifespanText(c.person.lifespan), c.adopted ? t('hourglass_adopted') : null, c.person.repeat ? t('repeat_pill') : null].filter(Boolean).join(', ');
  const selectedCard = selectedId == null ? null : below?.cards.find((c) => c.person.id === selectedId) ?? null;
  const tipAtSlot = (slot: FanSlot) => {
    if (!view) return;
    const { x, y } = labelPlacement(slot);
    showTip(slot, view.x + x * view.k, view.y + y * view.k);
  };
  const tipAtPointer = (slot: FanSlot, e: React.PointerEvent) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || e.pointerType !== 'mouse') return;
    showTip(slot, e.clientX - rect.left, e.clientY - rect.top);
  };

  const activate = (slot: FanSlot, el: SVGElement) => {
    if (slot.person) onSelect(slot.person.id);
    else if (onAddParent && slot.childId != null && slot.slot != null) {
      onAddParent({ childId: slot.childId, slot: slot.slot, childName: slot.childName ?? '' }, el);
    }
  };

  const menuGestures = usePersonMenuGestures(onPersonMenu);

  const root = layout.slots[0];
  const middle = root?.person;
  // The centre is a whole circle in either shape.
  const slotPath = (s: FanSlot) => (s.generation === 0 ? segmentPath(0, s.r1, 0, 360) : segmentPath(s.r0, s.r1, s.a0, s.a1));
  const selectedSlot = selectedId == null ? null : layout.slots.find((s) => s.person?.id === selectedId) ?? null;

  // The centre: photo, then the name on one or two lines, then the years, stacked in the middle of the circle.
  const centre = (() => {
    if (!middle || !root) return null;
    const r = root.r1;
    const years = showYears ? lifespanText(middle.lifespan) : '';
    const blockH = (nameCount: number) => CENTRE_PHOTO + CENTRE_GAP + nameCount * CENTRE_NAME_LH + (years ? CENTRE_YEARS_LH : 0);
    // Room for a name line: the disc's width at that height, less a margin.
    const roomAt = (y: number) => 2 * Math.sqrt(Math.max(0, r * r - (Math.abs(y) + CENTRE_NAME / 2) ** 2)) * 0.88;
    const top = (n: number) => -blockH(n) / 2;
    const nameTop = (n: number) => top(n) + CENTRE_PHOTO + CENTRE_GAP + CENTRE_NAME_LH / 2;
    // Room is measured at the line furthest from the middle (the second, when there are two).
    const twoLines = middle.name.trim().includes(' ');
    const nLines = twoLines ? 2 : 1;
    const nameLines = centreNameLines(middle.name, roomAt(nameTop(nLines) + (nLines - 1) * CENTRE_NAME_LH), CENTRE_NAME);
    const n = nameLines.length;
    return {
      photoY: top(n),
      nameLines,
      nameY: nameTop(n),
      years,
      yearsY: nameTop(n) + (n - 1) * CENTRE_NAME_LH + CENTRE_NAME_LH / 2 + CENTRE_YEARS_LH / 2,
    };
  })();

  return (
    <div
      ref={wrapRef}
      className="fan-chart relative w-full h-full overflow-hidden select-none touch-none bg-surface"
      onPointerDown={onPointerDown}
      onClick={(e) => { if (e.target === e.currentTarget || e.target === svgRef.current) { if (!moved.current) onBackgroundClick?.(); } }}
    >
      <svg
        ref={svgRef}
        className="block w-full h-full"
        role="group"
        aria-label={t(below ? 'hourglass_aria' : 'fan_aria', { name: middle?.name ?? '' })}
        {...menuGestures}
        onContextMenu={(e) => { setTip(null); menuGestures.onContextMenu(e); }}
        onPointerLeave={() => setTip(null)}
      >
        {view && (
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            {layout.slots.map((s) => {
              // An "add a parent" slot means nothing in a picture. The export filter
              // can't reach inside the SVG, so the slot is left out while exporting.
              if (exporting && !s.person) return null;
              const d = slotPath(s);
              const tint = colour === 'lines' && s.person ? lineTint(s) : null;
              const bucket = bucketOf(s);
              const fill = bucket ? bucketFill(bucket) : null;
              const faded = !exporting && activeRow != null && s.person != null && (!bucket || bucketId(bucket) !== activeRow);
              const mark = colorblind && bucket && s.generation > 0 ? segmentMark(s, bucket, facts?.get(s.person!.id)) : null;
              const label = slotLabel(s);
              const plus = s.person ? null : labelPlacement(s);
              return (
                <g key={s.n} className={s.person?.repeat ? 'opacity-60' : s.person ? undefined : 'fan-gap'}>
                  <path
                    d={d}
                    role="button"
                    tabIndex={0}
                    aria-label={label}
                    aria-pressed={s.person ? s.person.id === selectedId : undefined}
                    data-fan-slot={s.n}
                    data-person-id={s.person?.id}
                    className={`fan-seg cursor-pointer outline-none${s.person ? '' : ' fan-gap__seg'}`}
                    fill={s.person ? 'var(--card)' : 'transparent'}
                    stroke={s.person ? 'var(--surface)' : 'var(--text-muted)'}
                    strokeWidth={s.person ? 2 : 1.2}
                    strokeDasharray={s.person ? undefined : '4 3'}
                    vectorEffect="non-scaling-stroke"
                    onClick={(e) => { if (moved.current) return; e.stopPropagation(); activate(s, e.currentTarget); }}
                    onDoubleClick={(e) => { e.stopPropagation(); if (s.person && s.generation > 0) onRecentre(s.person.id); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(s, e.currentTarget); }
                    }}
                    onPointerMove={(e) => tipAtPointer(s, e)}
                    onPointerLeave={() => setTip(null)}
                    onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) tipAtSlot(s); }}
                    onBlur={() => setTip(null)}
                  />
                  {plus && (
                    <path className="fan-gap__plus" d={`M${plus.x - 6},${plus.y}h12M${plus.x},${plus.y - 6}v12`} stroke="var(--color-text)" strokeWidth={1.6} strokeLinecap="round" pointerEvents="none" />
                  )}
                  {tint && <path d={d} fill={tint.colour} fillOpacity={tint.opacity} pointerEvents="none" />}
                  {fill && <path d={d} fill={fill} stroke="var(--surface)" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
                  {colour === 'plain' && s.person && s.generation >= 2 && s.generation % 2 === 0 && (
                    <path d={d} fill="var(--text)" fillOpacity={0.04} pointerEvents="none" />
                  )}
                  {s.link && (
                    <path d={d} fill="none" stroke="var(--text-muted)" strokeWidth={1.4} strokeDasharray="5 3" pointerEvents="none" vectorEffect="non-scaling-stroke" />
                  )}
                  {s.person && s.generation > 0 && <SlotText slot={s} years={showYears ? lifespanText(s.person.lifespan) : ''} strong={!!fill} inset={mark ? 4 : 0} />}
                  {mark && <SegmentMark slot={s} mark={mark} />}
                  {faded && <path d={d} fill="var(--surface)" fillOpacity={0.72} pointerEvents="none" />}
                </g>
              );
            })}
            {below && (
              <g>
                {below.edges.map((e, i) => (
                  <path key={i} d={e.d} fill="none" stroke="var(--color-tree-edge)" strokeWidth={1.4} strokeDasharray={e.dashed ? '5 4' : undefined} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                ))}
                {below.pills.map((pill) => {
                  const text = pillWords(pill.partner);
                  return (
                    <g key={pill.partner.id}>
                      <rect
                        x={pill.x - pill.w / 2} y={pill.y} width={pill.w} height={HG_PILL_H} rx={HG_PILL_H / 2}
                        role="button" tabIndex={0} aria-label={text} data-person-id={pill.partner.id}
                        aria-pressed={pill.partner.id === selectedId}
                        className="fan-seg cursor-pointer outline-none"
                        fill="var(--surface-2)" stroke={pill.partner.id === selectedId ? 'var(--primary)' : 'var(--border)'}
                        strokeWidth={pill.partner.id === selectedId ? 2.5 : 1} vectorEffect="non-scaling-stroke"
                        onClick={(e) => { if (moved.current) return; e.stopPropagation(); onSelect(pill.partner.id); }}
                        onDoubleClick={(e) => { e.stopPropagation(); onRecentre(pill.partner.id); }}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(pill.partner.id); } }}
                      />
                      <text x={pill.x} y={pill.y + HG_PILL_H / 2} textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={500} fill="var(--text-muted)" pointerEvents="none">
                        {fitText(text, pill.w - 16, 11)}
                      </text>
                    </g>
                  );
                })}
                {below.cards.map((c) => {
                  const years = showYears ? lifespanText(c.person.lifespan) : '';
                  const lines = 1 + (years ? 1 : 0) + (c.adopted ? 1 : 0);
                  const top = c.y + c.h / 2 - ((lines - 1) * 14) / 2;
                  return (
                    <g key={`${c.person.id}-${c.generation}-${c.x}`} className={c.person.repeat ? 'opacity-60' : undefined}>
                      <rect
                        x={c.x - c.w / 2} y={c.y} width={c.w} height={c.h} rx={8}
                        role="button" tabIndex={0} aria-label={cardLabel(c)} data-person-id={c.person.id}
                        aria-pressed={c.person.id === selectedId}
                        className="fan-seg cursor-pointer outline-none"
                        fill="var(--card)" stroke={c.adopted ? 'var(--text-muted)' : 'var(--border)'} strokeWidth={1.2}
                        strokeDasharray={c.adopted ? '5 3' : undefined} vectorEffect="non-scaling-stroke"
                        onClick={(e) => { if (moved.current) return; e.stopPropagation(); onSelect(c.person.id); }}
                        onDoubleClick={(e) => { e.stopPropagation(); onRecentre(c.person.id); }}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(c.person.id); } }}
                        onPointerMove={(e) => cardTipAtPointer(c, e)}
                        onPointerLeave={() => setTip(null)}
                        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) cardTipAt(c); }}
                        onBlur={() => setTip(null)}
                      />
                      <text x={c.x} y={top} textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={600} fill="var(--text)" pointerEvents="none">
                        {fitText(c.person.name, c.w - 14, 12)}
                      </text>
                      {years && (
                        <text x={c.x} y={top + 14} textAnchor="middle" dominantBaseline="central" className="date-mono" fontSize={10.5} fill="var(--text-muted)" pointerEvents="none">{years}</text>
                      )}
                      {c.adopted && (
                        <text x={c.x} y={top + (years ? 28 : 14)} textAnchor="middle" dominantBaseline="central" fontSize={9.5} fontWeight={600} letterSpacing={0.4} fill="var(--text-muted)" pointerEvents="none">
                          {t('hourglass_adopted')}
                        </text>
                      )}
                    </g>
                  );
                })}
                {selectedCard && (
                  <rect x={selectedCard.x - selectedCard.w / 2} y={selectedCard.y} width={selectedCard.w} height={selectedCard.h} rx={8}
                    fill="none" stroke="var(--primary)" strokeWidth={2.5} pointerEvents="none" vectorEffect="non-scaling-stroke" />
                )}
              </g>
            )}
            {/* The selected outline goes over every segment, so no neighbour paints over its edges. */}
            {selectedSlot && (
              <path d={slotPath(selectedSlot)} fill="none" stroke="var(--primary)" strokeWidth={2.5} pointerEvents="none" vectorEffect="non-scaling-stroke" />
            )}
            {centre && (
              <g pointerEvents="none">
                {centre.nameLines.map((line, i) => (
                  <text key={i} x={0} y={centre.nameY + i * CENTRE_NAME_LH} textAnchor="middle" dominantBaseline="central" className="serif" fontSize={CENTRE_NAME} fontWeight={600} fill="var(--text)">
                    {line}
                  </text>
                ))}
                {centre.years && (
                  <text x={0} y={centre.yearsY} textAnchor="middle" dominantBaseline="central" className="date-mono" fontSize={10.5} fill={root && bucketOf(root) && bucketFill(bucketOf(root)!) ? 'var(--text)' : 'var(--text-muted)'}>
                    {centre.years}
                  </text>
                )}
              </g>
            )}
          </g>
        )}
      </svg>

      {/* The centre photo sits over the SVG as plain HTML, scaled with the view, so the
          image export draws it whole (a photo in an SVG foreignObject came out cut in half). */}
      {view && centre && middle && (
        <div className="absolute left-0 top-0 pointer-events-none" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: '0 0' }}>
          <div className="absolute" style={{ left: -CENTRE_PHOTO / 2, top: centre.photoY }}>
            <PersonAvatar as="div" size={CENTRE_PHOTO} decorative mediaId={middle.photoMediaId} focalX={middle.focalX} focalY={middle.focalY}
              focalRadius={middle.focalRadius ?? undefined} sex={middle.sex ?? null} initials={initialsFromName(middle.name)} name={middle.name} treeId={treeId} />
          </div>
        </div>
      )}

      {tip && (
        <div
          role="presentation"
          data-fan-controls="" className="dark-island pointer-events-none absolute z-10 rounded-md px-2.5 py-1.5 text-meta shadow-md bg-[color:var(--color-hero-bg)] text-[color:var(--color-text)] whitespace-nowrap"
          style={{ left: tip.x + 14, top: tip.y + 14 }}
        >
          {tip.card ? (
            <>
              <div className="font-semibold">{tip.card.person.name}</div>
              {[lifespanText(tip.card.person.lifespan), tip.card.adopted ? t('hourglass_adopted') : null, tip.card.person.repeat ? t('repeat_pill') : null]
                .filter(Boolean).map((line, i) => <div key={`${i}-${line}`}>{line}</div>)}
              <div className="opacity-75">{t('fan_recentre_hint')}</div>
            </>
          ) : !tip.slot ? null : tip.slot.person ? (
            <>
              <div className="font-semibold">{tip.slot.person.name}</div>
              {[lifespanText(tip.slot.person.lifespan), linkWord(tip.slot.link), tip.slot.person.repeat ? t('repeat_pill') : null, ...valueLines(tip.slot.person)]
                .filter(Boolean).map((line, i) => <div key={`${i}-${line}`}>{line}</div>)}
              {tip.slot.generation > 0 && <div className="opacity-75">{t('fan_recentre_hint')}</div>}
            </>
          ) : (
            <div>{slotLabel(tip.slot)}</div>
          )}
        </div>
      )}

      {research && keyRows.length > 0 && (
        exporting ? (
          <div ref={keyRef} className="absolute left-4 bottom-4">
            <FanKey title={t(`fan_colour_${research}`)} rows={keyRows} active={null} pinned={null}
              onHover={() => {}} onPin={() => {}} symbols={colorblind} phone={false} placement="export" />
          </div>
        ) : (
          <FanKey title={t(`fan_colour_${research}`)} subtitle={t(`fan_key_sub_${research}`)} rows={keyRows} active={activeRow} pinned={pinnedRow}
            onHover={setHotRow} onPin={setPinnedRow} symbols={colorblind} phone={phone} placement="canvas" />
        )
      )}
      {exporting && research && middle && (
        <div className="absolute left-4 top-3">
          <div className="serif text-md font-semibold text-text">{t('fan_export_title', { name: middle.name })}</div>
          <div className="text-meta text-text-muted">{t('fan_export_sub', { view: t(`fan_colour_${research}`), date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date()) })}</div>
        </div>
      )}

      <div data-fan-controls="" className="hidden md:flex absolute right-3 bottom-3 flex-col rounded-lg border border-border bg-card overflow-hidden shadow-sm" onPointerDown={(e) => e.stopPropagation()}>
        <ZoomButton label={t('zoom_in')} onClick={() => zoomAt(1.25)}><Plus className="w-4 h-4" aria-hidden="true" /></ZoomButton>
        <ZoomButton label={t('zoom_out')} onClick={() => zoomAt(0.8)}><Minus className="w-4 h-4" aria-hidden="true" /></ZoomButton>
        <ZoomButton label={t('zoom_fit')} onClick={fit}><Maximize2 className="w-3.5 h-3.5" aria-hidden="true" /></ZoomButton>
      </div>
    </div>
  );
});

export default FanChart;

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="grid place-items-center w-8 h-8 text-text cursor-pointer hover:bg-hover-surface focus-ring-inset [&+button]:border-t [&+button]:border-border">
      {children}
    </button>
  );
}

/** A segment's words, as much as fits (#376 G1). */
function SlotText({ slot, years, strong = false, inset = 0 }: { slot: FanSlot; years: string; strong?: boolean; inset?: number }) {
  const arcId = `fan-arc-${useId().replace(/[^\w-]/g, '')}`;
  const person = slot.person!;
  if (slot.label === 'none') return null;
  // A mark in the outer corner nudges the words inward a little.
  const { x, y, rotate } = labelPlacement(inset ? { ...slot, r1: slot.r1 - 2 * inset } : slot);
  const room = labelRoom(slot);
  const given = person.name.split(' ')[0];
  let lines: { text: string; kind: 'name' | 'years' }[];
  let size = 11.5;
  if (slot.label === 'along') {
    const whole = fitText(person.name, room, size);
    if (whole === person.name || !person.name.includes(' ')) lines = [{ text: whole, kind: 'name' }];
    // The fourth ring's segments are narrow but deep: up to three lines, evenly split.
    else if (slot.generation === FAN_THREE_LINE_GENERATION) lines = splitName(person.name, 3).map((text) => ({ text: fitText(text, room, size), kind: 'name' }));
    else lines = [{ text: fitText(given, room, size), kind: 'name' }, { text: fitText(person.name.slice(given.length + 1), room, size), kind: 'name' }];
  } else if (slot.label === 'outward') {
    size = 10;
    lines = [{ text: fitText(person.name, room, size), kind: 'name' }];
  } else {
    size = 9;
    lines = [{ text: fitText(given, room, size), kind: 'name' }];
    // The fifth ring adds the last name beside it, when the segment is wide enough for two lines.
    const words = person.name.split(/\s+/).filter(Boolean);
    const arc = (Math.PI / 180) * (slot.a1 - slot.a0) * ((slot.r0 + slot.r1) / 2);
    if (slot.generation === FAN_SURNAME_GENERATION && words.length > 1 && arc >= 2 * (size + 2) + 4) {
      lines.push({ text: fitText(words[words.length - 1], room, size), kind: 'name' });
    }
    years = '';
  }
  if (years) lines.push({ text: years, kind: 'years' });
  const lh = size + 2;
  const style = (l: (typeof lines)[number]) => ({
    fontSize: l.kind === 'years' ? size - 1.5 : size,
    fontWeight: l.kind === 'name' ? 600 : 400,
    className: l.kind === 'years' ? 'date-mono' : undefined,
    // On a shaded segment the years go full strength, so they keep their contrast (#394).
    fill: l.kind === 'years' && !strong ? 'var(--text-muted)' : 'var(--text)',
  });
  // The inner rings' words bend with the arc (each line on its own arc, in reading order).
  if (slot.label === 'along' && slot.generation <= FAN_CURVED_GENERATIONS) {
    return (
      <g pointerEvents="none">
        <defs>
          {lines.map((_, i) => <path key={i} id={`${arcId}-${i}`} d={labelArc(slot, (i - (lines.length - 1) / 2) * lh)} />)}
        </defs>
        {lines.map((l, i) => (
          <text key={i} dominantBaseline="central" {...style(l)}>
            <textPath href={`#${arcId}-${i}`} startOffset="50%" textAnchor="middle">{l.text}</textPath>
          </text>
        ))}
      </g>
    );
  }
  return (
    <g transform={`translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${rotate.toFixed(1)})`} pointerEvents="none">
      {lines.map((l, i) => (
        <text
          key={i}
          x={0}
          y={(i - (lines.length - 1) / 2) * lh}
          textAnchor="middle"
          dominantBaseline="central"
          {...style(l)}
        >
          {l.text}
        </text>
      ))}
    </g>
  );
}

/**
 * Colourblind mode's mark (#394): a small badge in the segment's outer corner with
 * the Research helps symbol or the count. Left off segments too small to hold it.
 */
function SegmentMark({ slot, mark }: { slot: FanSlot; mark: SegmentMarkValue }) {
  const rm = (slot.r0 + slot.r1) / 2;
  const arc = (Math.PI / 180) * (slot.a1 - slot.a0) * rm;
  if (arc < 18 || slot.r1 - slot.r0 < 30) return null;
  const rb = slot.r1 - 10;
  const da = arc > 40 ? (11 / rb) * (180 / Math.PI) : (slot.a1 - slot.a0) / 2;
  const a = ((slot.a1 - da) * Math.PI) / 180;
  const x = rb * Math.cos(a);
  const y = rb * Math.sin(a);
  return (
    <g transform={`translate(${x.toFixed(1)},${y.toFixed(1)})`} pointerEvents="none" aria-hidden="true">
      <circle r={7.5} fill="var(--card)" stroke="var(--text)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
      {mark.kind ? <FanSymbol kind={mark.kind} /> : (
        <text x={0} y={0.5} textAnchor="middle" dominantBaseline="central" fontSize={mark.count! > 99 ? 7 : 9.5} fontWeight={600} fill="var(--text)">{mark.count! > 99 ? '99+' : mark.count}</text>
      )}
    </g>
  );
}
