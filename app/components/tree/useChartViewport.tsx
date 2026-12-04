'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from '@/lib/icons';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export interface ChartView { x: number; y: number; k: number }
export interface ChartBounds { x: number; y: number; width: number; height: number }

/**
 * Pan and zoom for the SVG charts (the fan #376, the hourglass #409, the pedigree
 * #410): drag pans, the wheel and a pinch zoom, `fit` puts the whole drawing in the
 * window (never blown up past 1.4×) and runs again when `fitVersion` changes or the
 * window resizes. A press that moved is not a click: read `moved.current` in a
 * click handler.
 */
export function useChartViewport(bounds: ChartBounds, fitVersion: number) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ChartView | null>(null);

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

  // Drag to pan, two fingers to pinch. One set of window listeners serves every
  // pointer that is down, so a pinch's moves are handled once each.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const pressStart = useRef({ x: 0, y: 0 });
  const onWindowMove = useRef<(ev: PointerEvent) => void>(() => {});
  const handleMove = (ev: PointerEvent) => {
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
  // The window listeners call the latest handler.
  useEffect(() => { onWindowMove.current = handleMove; });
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

  return { wrapRef, view, setView, fit, zoomAt, onPointerDown, moved };
}

/** The corner buttons: zoom in, zoom out, fit. Left out of an exported picture. */
export function ChartZoomControls({ labels, zoomAt, fit }: { labels: { in: string; out: string; fit: string }; zoomAt: (f: number) => void; fit: () => void }) {
  return (
    <div data-fan-controls="" className="hidden md:flex absolute right-3 bottom-3 flex-col rounded-lg border border-border bg-card overflow-hidden shadow-sm" onPointerDown={(e) => e.stopPropagation()}>
      <ZoomButton label={labels.in} onClick={() => zoomAt(1.25)}><Plus className="w-4 h-4" aria-hidden="true" /></ZoomButton>
      <ZoomButton label={labels.out} onClick={() => zoomAt(0.8)}><Minus className="w-4 h-4" aria-hidden="true" /></ZoomButton>
      <ZoomButton label={labels.fit} onClick={fit}><Maximize2 className="w-3.5 h-3.5" aria-hidden="true" /></ZoomButton>
    </div>
  );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="grid place-items-center w-8 h-8 text-text cursor-pointer hover:bg-hover-surface focus-ring-inset [&+button]:border-t [&+button]:border-border">
      {children}
    </button>
  );
}
