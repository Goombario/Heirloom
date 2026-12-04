/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refitDesktopWindow, stopWatchingResolution, waitForDevicePixelRatio } from '@/lib/desktop';

// The window-minimum refit (#85) that a text size change calls directly, since
// WebKitGTK fires no resolution media query change for a page zoom.

const h = vi.hoisted(() => ({ order: [] as string[], gate: null as null | (() => void) }));

vi.mock('@tauri-apps/api/window', () => {
  class LogicalSize { constructor(public width: number, public height: number) {} }
  let n = 0;
  return {
    LogicalSize,
    currentMonitor: async () => null,
    getCurrentWindow: () => ({
      scaleFactor: async () => 1,
      setMinSize: async (s: LogicalSize) => {
        const id = ++n;
        // The first fit is held open to check the second waits for it.
        if (id === 1) await new Promise<void>((r) => { h.gate = r; });
        h.order.push(`min ${id}`);
        void s;
      },
      innerSize: async () => ({ toLogical: () => ({ width: 2000, height: 2000 }) }),
      setSize: async () => {},
    }),
  };
});

function setRatio(value: number) {
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value });
}

beforeEach(() => { h.order.length = 0; setRatio(1); });
afterEach(() => { stopWatchingResolution(); vi.useRealTimers(); });

describe('waitForDevicePixelRatio', () => {
  it('resolves once the ratio changes', async () => {
    let done = false;
    const p = waitForDevicePixelRatio(1, 10_000).then(() => { done = true; });
    await new Promise((r) => setTimeout(r, 30));
    expect(done).toBe(false);
    setRatio(1.1);
    await p;
    expect(done).toBe(true);
  });

  it('gives up after the timeout when nothing changes', async () => {
    const start = performance.now();
    await waitForDevicePixelRatio(1, 50);
    expect(performance.now() - start).toBeGreaterThanOrEqual(45);
  });
});

describe('refitDesktopWindow', () => {
  it('runs fits one at a time, so a later zoom’s fit lands last', async () => {
    const first = refitDesktopWindow();
    const second = refitDesktopWindow();
    await vi.waitFor(() => expect(h.gate).not.toBeNull());
    // Without the queue the second fit would set its minimum while the first is held.
    await new Promise((r) => setTimeout(r, 30));
    expect(h.order).toEqual([]);
    h.gate!();
    await Promise.all([first, second]);
    expect(h.order).toEqual(['min 1', 'min 2']);
  });
});
