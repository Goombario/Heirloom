'use client';

import React, { memo, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronUp, ChevronLeft, ChevronRight } from 'lucide-react';
import type { NodeProps } from 'reactflow';
import type { ChartEdgeChild, ChartEdgeParentFamily, FlowNodeData } from './types';

/** The stub node's box: vertical stubs stand above or below the start card,
 *  horizontal ones lie to its left (parents) or right (children). Exported for the placement in TreeVisualization. */
export const EDGE_STUB_VERTICAL = { width: 200, height: 56 };
export const EDGE_STUB_HORIZONTAL = { width: 196, height: 32 };

const KIND_KEY = {
  Birth: 'edge_kind_birth', Adoption: 'edge_kind_adoption', Foster: 'edge_kind_foster',
  Step: 'edge_kind_step', Guardian: 'edge_kind_guardian', Unknown: 'edge_kind_unknown',
} as const;

/**
 * The way past the start person's edge of the chart (#367, locked A / P1 / D1).
 * Descendants: a dashed stub above the start card ends in a pill naming their
 * parents; one click re-roots on that family's first-listed partner, keeping the
 * view, so both parents and all their children show. With several parent
 * families (birth, adoptive) it opens a menu of them; it never picks by sex.
 * Ancestors: the mirror stub below the start card says how many children there
 * are; one child goes straight there, several open a list naming each child and
 * the other parent. Same dashed-stub language as the empty parent slots (#307).
 * Takes no layout room and is left out of an exported image.
 */
function ChartEdgeStubNodeInner({ data }: NodeProps<FlowNodeData>) {
  const t = useTranslations('treeView');
  const stub = data.edgeStub!;
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const firstItem = useRef<HTMLButtonElement>(null);
  const up = stub.direction === 'up';

  useEffect(() => {
    if (!open) return;
    firstItem.current?.focus();
    const onDoc = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        const items = Array.from(wrap.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
        if (items.length === 0) return;
        e.preventDefault();
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
          : (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next].focus();
        return;
      }
      if (e.key !== 'Escape') return;
      setOpen(false);
      wrap.current?.querySelector<HTMLButtonElement>('.tree-edge-stub__pill')?.focus();
    };
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDoc, true); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pair = (names: string[]) => (names.length > 1 ? t('edge_pair', { a: names[0], b: names[1] }) : names[0] ?? '');
  const familyNames = (f: ChartEdgeParentFamily) => pair(f.parents.map((p) => p.given));
  const go = (id: number) => { setOpen(false); stub.onGo(id); };

  let label: string;
  let aria: string;
  let single: number | null;
  if (up) {
    const fams = stub.parentFamilies;
    label = fams.length === 1 ? familyNames(fams[0]) : t('edge_up_several', { count: fams.length });
    aria = fams.length === 1
      ? t('edge_up_aria', { name: stub.rootName, names: pair(fams[0].parents.map((p) => p.name)) })
      : t('edge_up_menu_aria', { name: stub.rootName });
    single = fams.length === 1 ? fams[0].rootOn : null;
  } else {
    const kids = stub.children;
    label = t('edge_down_label', { count: kids.length });
    aria = kids.length === 1 ? t('edge_down_aria_one', { name: kids[0].name }) : t('edge_down_aria', { name: stub.rootName, count: kids.length });
    single = kids.length === 1 ? kids[0].id : null;
  }
  // Horizontal charts run oldest to youngest left to right: parents lie left, children right.
  const Icon = stub.horizontal ? (up ? ChevronLeft : ChevronRight) : up ? ChevronUp : ChevronDown;
  const box = stub.horizontal ? EDGE_STUB_HORIZONTAL : EDGE_STUB_VERTICAL;
  const cls = `tree-edge-stub tree-edge-stub--${stub.horizontal ? (up ? 'side' : 'side-end') : stub.direction}`;

  return (
    <div ref={wrap} className={cls} style={box}>
      <span aria-hidden="true" className="tree-edge-stub__line" />
      <button
        type="button"
        className="tree-edge-stub__pill nodrag nopan focus-ring"
        title={aria}
        {...(single == null ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': open } : {})}
        onClick={(e) => { e.stopPropagation(); if (single != null) go(single); else setOpen((o) => !o); }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Icon className="tree-edge-stub__icon" aria-hidden="true" />
        <span className="tree-edge-stub__text">{label}</span>
        {/* The visible label starts the accessible name (WCAG 2.5.3); the rest is for screen readers. */}
        <span className="sr-only">, {aria}</span>
      </button>
      {open && (
        <div role="menu" aria-label={up ? t('edge_menu_up') : t('edge_menu_down')} className="tree-edge-stub__menu nodrag nopan nowheel">
          <div aria-hidden="true" className="tree-edge-stub__menu-title">{up ? t('edge_menu_up') : t('edge_menu_down')}</div>
          {up
            ? stub.parentFamilies.map((f, i) => (
                <button key={`${f.rootOn}-${i}`} ref={i === 0 ? firstItem : undefined} type="button" role="menuitem"
                  className="tree-edge-stub__item focus-ring-inset" onClick={() => go(f.rootOn)}>
                  <span className="tree-edge-stub__item-name">{pair(f.parents.map((p) => p.name))}</span>
                  <span className="tree-edge-stub__item-sub">{t(KIND_KEY[f.kind])}</span>
                </button>
              ))
            : stub.children.map((c: ChartEdgeChild, i) => (
                <button key={c.id} ref={i === 0 ? firstItem : undefined} type="button" role="menuitem"
                  className="tree-edge-stub__item focus-ring-inset" onClick={() => go(c.id)}>
                  <span className="tree-edge-stub__item-name">{c.name}</span>
                  <span className="tree-edge-stub__item-sub">
                    {[c.birthYear != null ? String(c.birthYear) : null, c.otherParent ? t('edge_with', { name: c.otherParent.given }) : null].filter(Boolean).join(' · ')}
                  </span>
                </button>
              ))}
        </div>
      )}
    </div>
  );
}

export const ChartEdgeStubNode = memo(ChartEdgeStubNodeInner);
