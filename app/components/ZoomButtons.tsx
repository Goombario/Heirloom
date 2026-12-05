'use client';

import { Maximize2, Minus, Plus } from '@/lib/icons';

/**
 * Zoom in, zoom out and fit, in one bordered column. The one set for every zoomable
 * view: the card tree, the fan, hourglass and pedigree, and the full maps, so they
 * look and sit alike (bottom right). `className` places it; the default floats it in
 * the bottom-right corner of a positioned parent, from md up. Marked
 * `data-fan-controls` so no picture export draws it.
 */
export function ZoomButtons({ labels, onZoomIn, onZoomOut, onFit, className = 'hidden md:flex absolute right-3 bottom-3 z-10' }: {
  labels: { in: string; out: string; fit: string };
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  className?: string;
}) {
  return (
    <div data-fan-controls="" className={`${className} flex-col rounded-lg border border-border bg-card overflow-hidden shadow-sm`} onPointerDown={(e) => e.stopPropagation()}>
      <ZoomButton label={labels.in} onClick={onZoomIn}><Plus className="w-4 h-4" aria-hidden="true" /></ZoomButton>
      <ZoomButton label={labels.out} onClick={onZoomOut}><Minus className="w-4 h-4" aria-hidden="true" /></ZoomButton>
      <ZoomButton label={labels.fit} onClick={onFit}><Maximize2 className="w-3.5 h-3.5" aria-hidden="true" /></ZoomButton>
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
