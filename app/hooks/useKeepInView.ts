'use client';

import { useEffect, useRef } from 'react';

/**
 * Keeps an element that opens in place (an inline panel low on the page) in view:
 * while `active`, each time it grows the page scrolls just far enough to show it,
 * and not at all when it already fits. Smooth unless the reader asks for less motion.
 */
export function useKeepInView<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const reveal = () => {
      const r = el.getBoundingClientRect();
      if (r.bottom <= window.innerHeight && r.top >= 0) return;
      el.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    };
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    let lastH = el.offsetHeight;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (h > lastH) reveal();
      lastH = h;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [active]);
  return ref;
}
