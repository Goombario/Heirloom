import { describe, it, expect, vi, beforeEach } from 'vitest';

// Desktop, at launch (#412): a stored Drive sign-in Google refuses disconnects
// Drive and says why; anything else leaves it connected.

const h = vi.hoisted(() => ({ desktop: true, result: 'ok' as string }));
vi.mock('@/lib/desktop', () => ({ isDesktopApp: () => h.desktop }));
vi.mock('@/lib/data/drive/config', () => ({ DRIVE_CLIENT_ID: '', DRIVE_SCOPE: 's' }));
const checkStoredSignIn = vi.fn(() => Promise.resolve(h.result));
vi.mock('@/lib/data/drive/desktop-auth', () => ({
  checkStoredSignIn: () => checkStoredSignIn(),
  getDesktopToken: vi.fn(),
  signOutDesktop: vi.fn(() => Promise.resolve()),
}));

import { checkDesktopDriveSignIn, connectDrive, isDriveConnected, wasDriveSignInEnded } from '@/lib/data/drive/auth';
import { getDesktopToken } from '@/lib/data/drive/desktop-auth';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  h.desktop = true;
  h.result = 'ok';
  checkStoredSignIn.mockClear();
});

describe('checkDesktopDriveSignIn', () => {
  it('disconnects Drive and remembers why when Google refuses the stored sign-in', async () => {
    store.set('heirloom_drive_connected', 'true');
    h.result = 'refused';
    await checkDesktopDriveSignIn();
    expect(isDriveConnected()).toBe(false);
    expect(wasDriveSignInEnded()).toBe(true);
    expect(window.dispatchEvent).toHaveBeenCalled();
  });

  it.each(['ok', 'none', 'failed'])('stays connected when the check answers %s', async (result) => {
    store.set('heirloom_drive_connected', 'true');
    h.result = result;
    await checkDesktopDriveSignIn();
    expect(isDriveConnected()).toBe(true);
    expect(wasDriveSignInEnded()).toBe(false);
  });

  it('checks nothing when Drive was never connected, or outside the desktop app', async () => {
    await checkDesktopDriveSignIn();
    store.set('heirloom_drive_connected', 'true');
    h.desktop = false;
    await checkDesktopDriveSignIn();
    expect(checkStoredSignIn).not.toHaveBeenCalled();
  });

  it('clears the ended note on connecting again', async () => {
    store.set('heirloom_drive_ended', 'true');
    vi.mocked(getDesktopToken).mockResolvedValueOnce('at');
    await connectDrive();
    expect(wasDriveSignInEnded()).toBe(false);
    expect(isDriveConnected()).toBe(true);
  });
});
