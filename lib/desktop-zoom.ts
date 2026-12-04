/**
 * Desktop app text size: the webview zoom, kept between runs.
 *
 * Tauri's own `zoomHotkeysEnabled` zooms without telling the page, and its API
 * can set the zoom but not read it, so a level changed that way could never be
 * saved. The app handles Ctrl/⌘ + = − 0 itself instead, and Options › Appearance
 * sets the same stored level. Desktop only: browsers keep their own zoom.
 */

import { isDesktopApp, refitDesktopWindow, waitForDevicePixelRatio } from '@/lib/desktop';

/** The levels the shortcuts step through and Options offers, as zoom factors. */
export const ZOOM_LEVELS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75] as const;
export const DEFAULT_ZOOM = 1;

const STORAGE_KEY = 'desktopZoom';

/** The saved level, or the default when nothing valid is saved. */
export function readZoom(): number {
  if (typeof window === 'undefined') return DEFAULT_ZOOM;
  const saved = Number(localStorage.getItem(STORAGE_KEY));
  return (ZOOM_LEVELS as readonly number[]).includes(saved) ? saved : DEFAULT_ZOOM;
}

/** The next level up or down from `current`, held at the ends of the list. */
export function stepZoom(current: number, direction: 1 | -1): number {
  if (direction === 1) return ZOOM_LEVELS.find((z) => z > current + 1e-9) ?? ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
  return [...ZOOM_LEVELS].reverse().find((z) => z < current - 1e-9) ?? ZOOM_LEVELS[0];
}

export type ZoomAction = 'in' | 'out' | 'reset';

/**
 * The zoom shortcut a key press asks for, if any: Ctrl (⌘ on a Mac) with = or +,
 * − or _, or 0. Matches the typed character first, then the physical key, so it
 * works on layouts where + needs Shift and with the number pad.
 */
export function zoomShortcut(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey'>, mac: boolean): ZoomAction | null {
  if (e.altKey || (mac ? !e.metaKey : !e.ctrlKey)) return null;
  if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') return 'in';
  if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') return 'out';
  if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') return 'reset';
  return null;
}

let listeners: Array<() => void> = [];

/** Subscribe to level changes (for `useSyncExternalStore`). */
export function subscribeZoom(listener: () => void): () => void {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((l) => l !== listener);
  };
}

/**
 * Apply a level to the desktop webview, then refit the window minimum so the
 * desktop layout still fits: WebKitGTK reports no resolution change for a page
 * zoom, so DesktopWindowFit would not notice it. A no-op outside the desktop app.
 */
export async function applyZoom(level: number): Promise<void> {
  if (!isDesktopApp()) return;
  const before = window.devicePixelRatio;
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  await getCurrentWebview().setZoom(level);
  await waitForDevicePixelRatio(before);
  await refitDesktopWindow();
}

/** Save a level, apply it, and tell subscribers. A no-op outside the desktop app. */
export async function setZoom(level: number): Promise<void> {
  if (!isDesktopApp() || level === readZoom()) return;
  if (level === DEFAULT_ZOOM) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, String(level));
  for (const l of listeners) l();
  await applyZoom(level);
}
