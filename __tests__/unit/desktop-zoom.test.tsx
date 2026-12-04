/** @vitest-environment happy-dom */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { cheatsheet } from '@/lib/keyboard/shortcuts';
import { DEFAULT_ZOOM, ZOOM_LEVELS, readZoom, setZoom, stepZoom, zoomShortcut } from '@/lib/desktop-zoom';

// Desktop text size: the webview zoom, changed by Ctrl/⌘ + = − 0 or Options,
// and saved between runs. The web and static builds never touch it.

const h = vi.hoisted(() => ({
  calls: [] as string[],
  setZoom: vi.fn(async (_level: number) => {}),
  refit: vi.fn(async () => {}),
}));
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({ setZoom: async (level: number) => { h.calls.push(`zoom ${level}`); await h.setZoom(level); } }),
}));
vi.mock('@/lib/desktop', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/desktop')>()),
  waitForDevicePixelRatio: async () => { h.calls.push('wait'); },
  refitDesktopWindow: async () => { h.calls.push('refit'); await h.refit(); },
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key),
}));
vi.mock('@/app/components/LanguageProvider', () => ({ useLanguage: () => ({ language: 'en' }) }));

const capability = JSON.parse(readFileSync(join(process.cwd(), 'src-tauri', 'capabilities', 'default.json'), 'utf8'));
const config = JSON.parse(readFileSync(join(process.cwd(), 'src-tauri', 'tauri.conf.json'), 'utf8'));

function asDesktop(on: boolean) {
  const w = window as unknown as Record<string, unknown>;
  if (on) w.__TAURI_INTERNALS__ = {};
  else delete w.__TAURI_INTERNALS__;
}

const key = (k: Partial<KeyboardEvent>) => ({ key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, ...k });

beforeEach(() => {
  localStorage.clear();
  h.setZoom.mockClear();
  h.refit.mockClear();
  h.calls.length = 0;
});
afterEach(() => asDesktop(false));

describe('zoom levels', () => {
  it('steps up and down and holds at the ends', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1.25, -1)).toBe(1.1);
    expect(stepZoom(ZOOM_LEVELS[ZOOM_LEVELS.length - 1], 1)).toBe(1.75);
    expect(stepZoom(ZOOM_LEVELS[0], -1)).toBe(0.8);
  });

  it('reads only a saved level from the list', () => {
    expect(readZoom()).toBe(DEFAULT_ZOOM);
    localStorage.setItem('desktopZoom', '1.25');
    expect(readZoom()).toBe(1.25);
    localStorage.setItem('desktopZoom', '3');
    expect(readZoom()).toBe(DEFAULT_ZOOM);
    localStorage.setItem('desktopZoom', 'big');
    expect(readZoom()).toBe(DEFAULT_ZOOM);
  });
});

describe('zoom shortcuts', () => {
  it('needs Ctrl, or ⌘ on a Mac, and no Alt', () => {
    expect(zoomShortcut(key({ key: '=', ctrlKey: true }), false)).toBe('in');
    expect(zoomShortcut(key({ key: '=', metaKey: true }), true)).toBe('in');
    expect(zoomShortcut(key({ key: '=' }), false)).toBeNull();
    expect(zoomShortcut(key({ key: '=', metaKey: true }), false)).toBeNull();
    expect(zoomShortcut(key({ key: '=', ctrlKey: true, altKey: true }), false)).toBeNull();
  });

  it('accepts +, −, 0 by character or by key', () => {
    expect(zoomShortcut(key({ key: '+', ctrlKey: true }), false)).toBe('in');
    expect(zoomShortcut(key({ code: 'NumpadAdd', ctrlKey: true }), false)).toBe('in');
    expect(zoomShortcut(key({ key: '-', ctrlKey: true }), false)).toBe('out');
    expect(zoomShortcut(key({ key: '_', ctrlKey: true }), false)).toBe('out');
    expect(zoomShortcut(key({ key: '0', ctrlKey: true }), false)).toBe('reset');
    expect(zoomShortcut(key({ key: ')', code: 'Digit0', ctrlKey: true }), false)).toBe('reset');
    expect(zoomShortcut(key({ key: 'k', ctrlKey: true }), false)).toBeNull();
  });
});

describe('setZoom', () => {
  it('does nothing outside the desktop app', async () => {
    await setZoom(1.5);
    expect(localStorage.getItem('desktopZoom')).toBeNull();
    expect(h.setZoom).not.toHaveBeenCalled();
  });

  it('refits the window minimum once the new zoom is in place', async () => {
    asDesktop(true);
    await setZoom(1.25);
    expect(h.calls).toEqual(['zoom 1.25', 'wait', 'refit']);
  });

  it('does nothing when the level is unchanged', async () => {
    asDesktop(true);
    localStorage.setItem('desktopZoom', '1.75');
    await setZoom(1.75);
    expect(h.calls).toEqual([]);
  });

  it('saves and applies a level in the desktop app, and forgets the default', async () => {
    asDesktop(true);
    await setZoom(1.5);
    expect(localStorage.getItem('desktopZoom')).toBe('1.5');
    expect(h.setZoom).toHaveBeenLastCalledWith(1.5);
    await setZoom(DEFAULT_ZOOM);
    expect(localStorage.getItem('desktopZoom')).toBeNull();
    expect(h.setZoom).toHaveBeenLastCalledWith(1);
  });
});

describe('DesktopZoom', () => {
  it('applies the saved level at startup and steps it with the keys', async () => {
    asDesktop(true);
    localStorage.setItem('desktopZoom', '1.1');
    const { default: DesktopZoom } = await import('@/app/components/DesktopZoom');
    render(<DesktopZoom />);
    await vi.waitFor(() => expect(h.calls).toEqual(['zoom 1.1', 'wait', 'refit']));
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', ctrlKey: true })); });
    expect(h.setZoom).toHaveBeenLastCalledWith(1.25);
    expect(localStorage.getItem('desktopZoom')).toBe('1.25');
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true })); });
    expect(h.setZoom).toHaveBeenLastCalledWith(1);
    expect(localStorage.getItem('desktopZoom')).toBeNull();
  });

  it('leaves the keys alone in a browser', async () => {
    const { default: DesktopZoom } = await import('@/app/components/DesktopZoom');
    render(<DesktopZoom />);
    const e = new KeyboardEvent('keydown', { key: '=', ctrlKey: true, cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(h.setZoom).not.toHaveBeenCalled();
    expect(h.refit).not.toHaveBeenCalled();
  });
});

describe('TextSizeSetting', () => {
  it('shows only in the desktop app', async () => {
    const { default: TextSizeSetting } = await import('@/app/components/options/TextSizeSetting');
    const { unmount } = render(<TextSizeSetting />);
    expect(screen.queryByText('text_size_label')).toBeNull();
    unmount();
    asDesktop(true);
    render(<TextSizeSetting />);
    expect(screen.getByText('text_size_label')).toBeInTheDocument();
  });
});

describe('desktop wiring', () => {
  it('lets the page set the webview zoom, and keeps Tauri’s unsaved zoom keys off', () => {
    expect(capability.permissions).toContain('core:webview:allow-set-webview-zoom');
    expect(config.app.windows[0].zoomHotkeysEnabled).not.toBe(true);
  });

  it('lists the text size keys in the cheatsheet only in the desktop app', () => {
    const ids = (desktop: boolean) => cheatsheet(false, desktop).flatMap((g) => g.rows.map((r) => r.id));
    expect(ids(false)).not.toContain('text-size');
    expect(ids(true)).toContain('text-size');
  });
});
