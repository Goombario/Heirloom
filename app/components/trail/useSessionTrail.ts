'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  arrive, notePending, readTrail, stepId, takePending, writeTrail,
  type Arrival, type TrailStep,
} from '@/lib/trail/sessionTrail';

/** The Options switch (#26 T1): on unless turned off. */
const ENABLED_KEY = 'showSessionTrail';
const listeners = new Set<() => void>();

export function readTrailEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function writeTrailEnabled(on: boolean): void {
  try {
    localStorage.setItem(ENABLED_KEY, String(on));
  } catch {
    // Not remembered; the page still follows the switch until it reloads.
  }
  listeners.forEach((l) => l());
}

function subscribeEnabled(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Whether the trail shows. False on the server, so nothing flashes before hydration. */
export function useTrailEnabled(): boolean {
  return useSyncExternalStore(subscribeEnabled, readTrailEnabled, () => false);
}

// ── how the page was reached ─────────────────────────────────────────────────

/** The record page on screen, while one is. */
let current: string | null = null;
/** Back or Forward was pressed and no link has been followed since. */
let popped = false;

const DETAIL_PATH = /^\/(people|families|places|cases)\/view\/?$/;

/**
 * Trail links (#26): any link inside a record page's `<main>` to another record
 * page. The top nav and global search sit outside `<main>`, so following them
 * starts a new trail; `data-trail-off` opts a region out. Modifier clicks open
 * other tabs and leave this one's trail alone.
 */
function onDocumentClick(e: MouseEvent) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a) return;
  popped = false;
  if (!current || a.target === '_blank' || !a.closest('main[data-page-shell]') || a.closest('[data-trail-off]')) return;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin || !DETAIL_PATH.test(url.pathname)) return;
  notePending(current);
}

let installed = false;
function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  document.addEventListener('click', onDocumentClick, true);
  window.addEventListener('popstate', () => { popped = true; });
}

/** Going to a step from the trail itself counts as following a trail link. */
export function followTrail(): void {
  popped = false;
  if (current) notePending(current);
}

/**
 * Puts the record page on the trail once its record has loaded (pass null until
 * then) and returns the whole trail, the current page last.
 */
export function useSessionTrail(step: TrailStep | null): TrailStep[] {
  const [trail, setTrail] = useState<TrailStep[]>([]);
  const id = step ? stepId(step) : null;
  const label = step?.label ?? '';

  useEffect(() => {
    install();
    if (!step || !id) return;
    current = id;
    const from = takePending();
    const before = readTrail();
    const last = before.at(-1);
    const how: Arrival = from != null && last && stepId(last) === from ? 'link' : popped ? 'history' : 'other';
    popped = false;
    const next = arrive(before, step, how);
    writeTrail(next);
    setTrail(next);
    return () => { if (current === id) current = null; };
    // The step is identified by its id and label; a new object each render is not a new arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, label]);

  return trail;
}
