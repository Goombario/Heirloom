'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Maximize2, Minus, Plus } from '@/lib/icons';
import {
  fanBounds, fitText, labelPlacement, labelRoom, layoutFan, lineTint, segmentPath,
  type FanColour, type FanShape, type FanSlot,
} from '@/lib/tree/fan';
import PersonAvatar from '@/app/components/PersonAvatar';
import { initialsFromName } from '@/lib/utils/initials';
import type { GapTarget, TreeLifespan, TreeNode } from './types';

const DASH = '–';
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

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
  /** Draw empty slots for unknown parents (people who can add a parent only). */
  gaps: boolean;
  selectedId: number | null;
  onSelect: (personId: number) => void;
  onRecentre: (personId: number) => void;
  onAddParent?: (gap: GapTarget, anchor: SVGElement) => void;
  onBackgroundClick?: () => void;
  /** Bumped to put the fan back in the middle at the fitted size. */
  fitVersion: number;
  treeId?: number | null;
}>(function FanChart({ tree, shape, generations, colour, showYears, gaps, selectedId, onSelect, onRecentre, onAddParent, onBackgroundClick, fitVersion, treeId }, ref) {
  const t = useTranslations('treeView');
  const tl = useTranslations('lifespan');
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const layout = useMemo(() => layoutFan(tree, { generations, shape, gaps: gaps && !!onAddParent }), [tree, generations, shape, gaps, onAddParent]);
  const bounds = useMemo(() => fanBounds(layout), [layout]);
  const [view, setView] = useState<View | null>(null);
  const [tip, setTip] = useState<{ slot: FanSlot; x: number; y: number } | null>(null);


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
      const width = Math.ceil(bounds.width);
      const height = Math.ceil(bounds.height);
      const saved = { width: el.style.width, height: el.style.height };
      setTip(null);
      try {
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
          filter: (node) => !(node instanceof HTMLElement && node.dataset.fanControls != null),
        });
      } finally {
        el.style.width = saved.width;
        el.style.height = saved.height;
        fit();
      }
    },
  }), [bounds, fit]);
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
  const linkWord = (link: FanSlot['link']) => (link ? t(`fan_link_${link.toLowerCase() as 'adoption' | 'foster' | 'step' | 'guardian'}`) : null);
  const slotLabel = (s: FanSlot): string => {
    if (!s.person) return t('add_parent_for', { name: s.childName ?? t('this_person') });
    return [s.person.name, lifespanText(s.person.lifespan), linkWord(s.link), s.person.repeat ? t('repeat_pill') : null]
      .filter(Boolean).join(', ');
  };

  const showTip = (slot: FanSlot, x: number, y: number) => setTip({ slot, x, y });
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

  const root = layout.slots[0];
  const middle = root?.person;
  const half = layout.shape === 'half';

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
        aria-label={t('fan_aria', { name: middle?.name ?? '' })}
        onPointerLeave={() => setTip(null)}
      >
        {view && (
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            {layout.slots.map((s) => {
              const d = s.generation === 0
                ? segmentPath(0, s.r1, layout.start, layout.start + layout.sweep)
                : segmentPath(s.r0, s.r1, s.a0, s.a1);
              const tint = colour === 'lines' && s.person ? lineTint(s) : null;
              const selected = s.person != null && s.person.id === selectedId;
              const label = slotLabel(s);
              return (
                <g key={s.n} className={s.person?.repeat ? 'opacity-60' : undefined}>
                  <path
                    d={d}
                    role="button"
                    tabIndex={0}
                    aria-label={label}
                    aria-pressed={s.person ? selected : undefined}
                    data-fan-slot={s.n}
                    className="fan-seg cursor-pointer outline-none"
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
                  {tint && <path d={d} fill={tint.colour} fillOpacity={tint.opacity} pointerEvents="none" />}
                  {colour === 'plain' && s.person && s.generation >= 2 && s.generation % 2 === 0 && (
                    <path d={d} fill="var(--text)" fillOpacity={0.04} pointerEvents="none" />
                  )}
                  {s.link && (
                    <path d={d} fill="none" stroke="var(--text-muted)" strokeWidth={1.4} strokeDasharray="5 3" pointerEvents="none" vectorEffect="non-scaling-stroke" />
                  )}
                  {selected && (
                    <path d={d} fill="none" stroke="var(--primary)" strokeWidth={2.5} pointerEvents="none" vectorEffect="non-scaling-stroke" />
                  )}
                  {s.person && s.generation > 0 && <SlotText slot={s} years={showYears ? lifespanText(s.person.lifespan) : ''} />}
                </g>
              );
            })}
            {middle && (
              <g pointerEvents="none">
                <foreignObject x={-17} y={half ? -70 : -52} width={34} height={34}>
                  {/* Left out of the image export, which can't draw an HTML photo inside SVG. */}
                  <div data-fan-controls="">
                  <PersonAvatar as="div" size={34} decorative mediaId={middle.photoMediaId} focalX={middle.focalX} focalY={middle.focalY}
                    focalRadius={middle.focalRadius ?? undefined} sex={middle.sex ?? null} initials={initialsFromName(middle.name)} name={middle.name} treeId={treeId} />
                  </div>
                </foreignObject>
                <text x={0} y={half ? -24 : 0} textAnchor="middle" className="serif" fontSize={14} fontWeight={600} fill="var(--text)">
                  {fitText(middle.name, (root?.r1 ?? 72) * 1.7, 14)}
                </text>
                {showYears && (
                  <text x={0} y={half ? -8 : 16} textAnchor="middle" className="date-mono" fontSize={10.5} fill="var(--text-muted)">
                    {lifespanText(middle.lifespan)}
                  </text>
                )}
              </g>
            )}
          </g>
        )}
      </svg>

      {tip && tip.slot.person && (
        <div
          role="presentation"
          data-fan-controls="" className="dark-island pointer-events-none absolute z-10 rounded-md px-2.5 py-1.5 text-meta shadow-md bg-[color:var(--color-hero-bg)] text-[color:var(--color-text)] whitespace-nowrap"
          style={{ left: tip.x + 14, top: tip.y + 14 }}
        >
          <div className="font-semibold">{tip.slot.person.name}</div>
          {[lifespanText(tip.slot.person.lifespan), linkWord(tip.slot.link), tip.slot.person.repeat ? t('repeat_pill') : null]
            .filter(Boolean).map((line) => <div key={line}>{line}</div>)}
          {tip.slot.generation > 0 && <div className="opacity-75">{t('fan_recentre_hint')}</div>}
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
function SlotText({ slot, years }: { slot: FanSlot; years: string }) {
  const person = slot.person!;
  if (slot.label === 'none') return null;
  const { x, y, rotate } = labelPlacement(slot);
  const room = labelRoom(slot);
  const given = person.name.split(' ')[0];
  let lines: { text: string; kind: 'name' | 'years' }[];
  let size = 11.5;
  if (slot.label === 'along') {
    const whole = fitText(person.name, room, size);
    lines = whole === person.name || !person.name.includes(' ')
      ? [{ text: whole, kind: 'name' }]
      : [{ text: fitText(given, room, size), kind: 'name' }, { text: fitText(person.name.slice(given.length + 1), room, size), kind: 'name' }];
  } else if (slot.label === 'outward') {
    size = 10;
    lines = [{ text: fitText(person.name, room, size), kind: 'name' }];
  } else {
    size = 9;
    lines = [{ text: fitText(given, room, size), kind: 'name' }];
    years = '';
  }
  if (years) lines.push({ text: years, kind: 'years' });
  const lh = size + 2;
  return (
    <g transform={`translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${rotate.toFixed(1)})`} pointerEvents="none">
      {lines.map((l, i) => (
        <text
          key={i}
          x={0}
          y={(i - (lines.length - 1) / 2) * lh}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={l.kind === 'years' ? size - 1.5 : size}
          fontWeight={l.kind === 'name' ? 600 : 400}
          className={l.kind === 'years' ? 'date-mono' : undefined}
          fill={l.kind === 'years' ? 'var(--text-muted)' : 'var(--text)'}
        >
          {l.text}
        </text>
      ))}
    </g>
  );
}
