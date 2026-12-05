'use client';

import { useEffect, useRef } from 'react';
import { isSearchSlash, readLetterShortcuts } from '@/lib/keyboard/shortcuts';

/**
 * True when a key press belongs to something else: a field, or a dialog or popover
 * over the page (a FormDialog, a finder). The `/` shortcut must leave it alone.
 */
function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return el.closest('[role="dialog"]') != null || el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.getAttribute('role') === 'combobox';
}

/**
 * `/` focuses the page's own search field (People, Families, Places, the library, the
 * tree's Find). It is a letter shortcut (#32), so Options can turn it off. Pair the
 * field with `aria-keyshortcuts="/"` and the `/` hint (`list-toolbar__kbd`).
 */
export function useSlashFocus<T extends HTMLElement>(enabled = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isSearchSlash(e) || e.defaultPrevented || typingIn(e.target) || !readLetterShortcuts()) return;
      const el = ref.current;
      if (!el || el.hasAttribute('disabled')) return;
      e.preventDefault();
      el.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [enabled]);
  return ref;
}
