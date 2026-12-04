/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// The desktop app's Drive section (#6): sign-in runs in the system browser, so
// the section shows a waiting state and explains failures.

vi.mock('@/app/hooks/useTimestamp', () => ({
  useTimestamp: () => ({ timestamp: (v: string) => String(v), activityTime: (v: string) => String(v) }),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'fr' }));
vi.mock('@/app/hooks/useIsDesktopApp', () => ({ useIsDesktopApp: () => true }));
vi.mock('@/lib/data/drive/config', () => ({ DRIVE_ENABLED: true, driveAvailable: (desktop: boolean) => desktop }));
vi.mock('@/lib/data/drive/auth', () => ({
  isDriveConnected: vi.fn(() => false),
  wasDriveSignInEnded: vi.fn(() => false),
  connectDrive: vi.fn(() => Promise.resolve()),
  disconnectDrive: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/lib/data/drive/backup', () => ({
  backupToDrive: vi.fn(),
  listDriveBackups: vi.fn(() => Promise.resolve([])),
  inspectDriveBackup: vi.fn(),
}));
vi.mock('@/lib/db/connection.pglite', () => ({ getDatabaseTotals: vi.fn(), loadDatabase: vi.fn() }));

const waiting = vi.hoisted(() => ({ value: false }));
const remembered = vi.hoisted(() => ({ value: null as boolean | null }));
vi.mock('@/lib/data/drive/desktop-auth', async () => {
  class DesktopSignInError extends Error {
    constructor(readonly reason: string) { super(reason); }
  }
  return {
    DesktopSignInError,
    isWaitingForBrowser: () => waiting.value,
    getRemembered: () => remembered.value,
    subscribeSignIn: () => () => {},
    setSignInPages: vi.fn(),
    reopenSignInPage: vi.fn(() => Promise.resolve()),
    cancelDesktopSignIn: vi.fn(() => Promise.resolve()),
  };
});

import * as auth from '@/lib/data/drive/auth';
import * as desktopAuth from '@/lib/data/drive/desktop-auth';
import DriveBackupSection from '@/app/components/DriveBackupSection';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  waiting.value = false;
  remembered.value = null;
  vi.mocked(auth.isDriveConnected).mockReturnValue(false);
  vi.mocked(auth.wasDriveSignInEnded).mockReturnValue(false);
});

describe('DriveBackupSection in the desktop app', () => {
  it('says Connect opens the browser, and sends the browser page texts in the app language', () => {
    render(<DriveBackupSection />);
    expect(screen.getByText('drive_desc_desktop')).toBeInTheDocument();
    expect(desktopAuth.setSignInPages).toHaveBeenCalledWith({
      lang: 'fr',
      okTitle: 'drive_browser_ok_title',
      okBody: 'drive_browser_ok_body',
      failTitle: 'drive_browser_fail_title',
      failBody: 'drive_browser_fail_body',
    });
  });

  it('shows the waiting state with reopen and cancel', () => {
    waiting.value = true;
    render(<DriveBackupSection />);
    expect(screen.getByRole('status')).toHaveTextContent('drive_waiting_title');
    expect(screen.queryByRole('button', { name: 'drive_connect' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'drive_waiting_reopen' }));
    expect(desktopAuth.reopenSignInPage).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'drive_waiting_cancel' }));
    expect(desktopAuth.cancelDesktopSignIn).toHaveBeenCalled();
  });

  it('says sign-in did not finish when Google refuses or the wait runs out', async () => {
    vi.mocked(auth.connectDrive).mockRejectedValueOnce(new desktopAuth.DesktopSignInError('refused'));
    render(<DriveBackupSection />);
    fireEvent.click(screen.getByRole('button', { name: 'drive_connect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('drive_signin_unfinished');
  });

  it('shows nothing when the person cancels', async () => {
    vi.mocked(auth.connectDrive).mockRejectedValueOnce(new desktopAuth.DesktopSignInError('cancelled'));
    render(<DriveBackupSection />);
    fireEvent.click(screen.getByRole('button', { name: 'drive_connect' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'drive_connect' })).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says the sign-in stays on this computer once connected (#412)', () => {
    vi.mocked(auth.isDriveConnected).mockReturnValue(true);
    render(<DriveBackupSection />);
    expect(screen.getByText('drive_session_note')).toBeInTheDocument();
  });

  it('stays connected and says so when Disconnect cannot forget the sign-in', async () => {
    vi.mocked(auth.isDriveConnected).mockReturnValue(true);
    vi.mocked(auth.disconnectDrive).mockRejectedValueOnce(new desktopAuth.DesktopSignInError('failed'));
    render(<DriveBackupSection />);
    fireEvent.click(screen.getByRole('button', { name: 'drive_disconnect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('drive_error');
    expect(screen.getByRole('button', { name: 'drive_disconnect' })).toBeInTheDocument();
  });

  it('says why it will ask again when there is no password store', () => {
    vi.mocked(auth.isDriveConnected).mockReturnValue(true);
    remembered.value = false;
    render(<DriveBackupSection />);
    expect(screen.getByText('drive_no_store_note')).toBeInTheDocument();
    expect(screen.queryByText('drive_session_note')).not.toBeInTheDocument();
  });

  it('says Google ended the sign-in, with Connect, and clears it on connecting', async () => {
    vi.mocked(auth.wasDriveSignInEnded).mockReturnValue(true);
    render(<DriveBackupSection />);
    expect(screen.getByRole('status')).toHaveTextContent('drive_ended_title');
    expect(screen.getByRole('status')).toHaveTextContent('drive_ended_body');
    expect(screen.queryByText('drive_desc_desktop')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'drive_connect' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'drive_disconnect' })).toBeInTheDocument());
    expect(screen.queryByText('drive_ended_title')).not.toBeInTheDocument();
  });

  it('turns to the ended state when the launch check disconnects Drive', async () => {
    vi.mocked(auth.isDriveConnected).mockReturnValue(true);
    render(<DriveBackupSection />);
    expect(screen.getByRole('button', { name: 'drive_disconnect' })).toBeInTheDocument();
    vi.mocked(auth.isDriveConnected).mockReturnValue(false);
    vi.mocked(auth.wasDriveSignInEnded).mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('heirloom:backup')); });
    expect(screen.getByRole('status')).toHaveTextContent('drive_ended_title');
    expect(screen.getByRole('button', { name: 'drive_connect' })).toBeInTheDocument();
  });
});
