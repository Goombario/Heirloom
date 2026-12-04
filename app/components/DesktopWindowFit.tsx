'use client';

import { useEffect } from 'react';
import { isDesktopApp, refitDesktopWindow, stopWatchingResolution } from '@/lib/desktop';

/**
 * Desktop app only. Keeps the window's minimum size wide enough for the
 * desktop layout at the webview's current zoom (#85), and refits when that
 * zoom changes (a text-scale change, or a move to a monitor with another scale).
 * A text size change refits from lib/desktop-zoom.ts.
 */
export default function DesktopWindowFit() {
  useEffect(() => {
    if (!isDesktopApp()) return;
    void refitDesktopWindow();
    return stopWatchingResolution;
  }, []);
  return null;
}
