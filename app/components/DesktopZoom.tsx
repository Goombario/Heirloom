'use client';

import { useEffect } from 'react';
import { isDesktopApp } from '@/lib/desktop';
import { DEFAULT_ZOOM, applyZoom, readZoom, setZoom, stepZoom, zoomShortcut } from '@/lib/desktop-zoom';
import { isMacPlatform } from '@/lib/keyboard/shortcuts';

/**
 * Desktop app only. Applies the saved text size at startup and handles the zoom
 * shortcuts (Ctrl/⌘ + = − 0), saving each change. DesktopWindowFit then refits
 * the window minimum, since the zoom changes devicePixelRatio.
 */
export default function DesktopZoom() {
  useEffect(() => {
    if (!isDesktopApp()) return;
    const saved = readZoom();
    // The webview starts at 100%, so only a saved level needs applying.
    if (saved !== DEFAULT_ZOOM) applyZoom(saved).catch(() => {});
    const mac = isMacPlatform();
    const onKey = (e: KeyboardEvent) => {
      const action = zoomShortcut(e, mac);
      if (!action) return;
      e.preventDefault();
      const next = action === 'reset' ? DEFAULT_ZOOM : stepZoom(readZoom(), action === 'in' ? 1 : -1);
      setZoom(next).catch(() => {});
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
