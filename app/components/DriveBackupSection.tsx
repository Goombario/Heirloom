'use client';

import { useState, useEffect, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { driveAvailable } from '@/lib/data/drive/config';
import { connectDrive, disconnectDrive, isDriveConnected, wasDriveSignInEnded } from '@/lib/data/drive/auth';
import {
  DesktopSignInError,
  cancelDesktopSignIn,
  getRemembered,
  isWaitingForBrowser,
  reopenSignInPage,
  setSignInPages,
  subscribeSignIn,
} from '@/lib/data/drive/desktop-auth';
import { backupToDrive, listDriveBackups, inspectDriveBackup, type DriveFile } from '@/lib/data/drive/backup';
import { restoreErrorKey } from '@/lib/db/restore-errors';
import { getDatabaseTotals, loadDatabase, type DatabaseTotals } from '@/lib/db/connection.pglite';
import { BACKUP_EVENT, notifyBackup } from '@/lib/data/backup-status';
import { Button } from '@/app/components/ui';
import ConfirmDialog from '@/app/components/ConfirmDialog';
import RestoreTotalsTable from '@/app/components/backup/RestoreTotalsTable';
import RestoreProgress from '@/app/components/backup/RestoreProgress';
import { AlertTriangle, Cloud, CloudUpload, CloudDownload, CloudOff, Loader2 } from '@/lib/icons';

import { useTimestamp } from '@/app/hooks/useTimestamp';
import { useIsDesktopApp } from '@/app/hooks/useIsDesktopApp';

const LAST_DRIVE_BACKUP_KEY = 'heirloom_last_drive_backup';

/**
 * The message for a failed Drive step. A desktop sign-in the person cancelled
 * needs none; one that Google refused or that ran out of time says so (#6).
 */
function driveErrorKey(err: unknown): 'drive_error' | 'drive_signin_unfinished' | null {
  if (err instanceof DesktopSignInError) {
    if (err.reason === 'cancelled') return null;
    if (err.reason === 'refused' || err.reason === 'timed_out') return 'drive_signin_unfinished';
  }
  return 'drive_error';
}

const noWait = () => false;
const notKnown = () => null;

/**
 * Manual Google Drive backup/restore for the local-first build.
 *
 * Renders nothing unless `DRIVE_ENABLED` (local build + a configured client ID),
 * so forks without a Google client ID never see it. Standalone for now — final
 * placement in the options UI is a follow-up decision.
 */
export default function DriveBackupSection() {
  const t = useTranslations('options');
  const locale = useLocale();
  const desktop = useIsDesktopApp();
  // Desktop only: true while Google's page is open in the system browser (#6).
  const waiting = useSyncExternalStore(subscribeSignIn, isWaitingForBrowser, noWait);
  // Desktop only: whether the sign-in is kept in the password store (#412).
  const remembered = useSyncExternalStore(subscribeSignIn, getRemembered, notKnown);
  const { timestamp } = useTimestamp();
  const [connected, setConnected] = useState(false);
  // Desktop: Google refused the stored sign-in at launch (#412).
  const [ended, setEnded] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Restore picker state
  const [loadingList, setLoadingList] = useState(false);
  const [backups, setBackups] = useState<DriveFile[] | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<'idle' | 'reading' | 'confirming' | 'restoring'>('idle');
  // The backup being read, then its download already rebuilt and counted, so the
  // confirmation compares it with this browser (BK-1, #850) and confirming
  // restores exactly what was inspected, without a second download.
  const [reading, setReading] = useState<DriveFile | null>(null);
  const [pending, setPending] = useState<{
    file: DriveFile;
    datadir: Blob;
    backup: DatabaseTotals;
    current: DatabaseTotals | null;
  } | null>(null);
  const restoreBusy = restoreStatus === 'reading' || restoreStatus === 'restoring';

  useEffect(() => {
    if (!desktop) return;
    setSignInPages({
      lang: locale,
      okTitle: t('drive_browser_ok_title'),
      okBody: t('drive_browser_ok_body'),
      failTitle: t('drive_browser_fail_title'),
      failBody: t('drive_browser_fail_body'),
    });
  }, [desktop, locale, t]);

  function showError(err: unknown) {
    const key = driveErrorKey(err);
    setError(key ? t(key) : null);
  }

  useEffect(() => {
    // Re-read when the launch check disconnects Drive (it fires the backup event).
    const read = () => {
      setConnected(isDriveConnected());
      setEnded(wasDriveSignInEnded());
    };
    read();
    const stored = localStorage.getItem(LAST_DRIVE_BACKUP_KEY);
    if (stored) setLastBackup(stored);
    window.addEventListener(BACKUP_EVENT, read);
    return () => window.removeEventListener(BACKUP_EVENT, read);
  }, []);

  async function handleConnect() {
    setError(null);
    setConnecting(true);
    try {
      await connectDrive();
      setConnected(true);
      setEnded(false);
    } catch (err) {
      showError(err);
    } finally {
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    setError(null);
    try {
      await disconnectDrive();
    } catch (err) {
      // Desktop: the stored sign-in survived, so Drive stays connected (#412).
      showError(err);
      return;
    }
    setConnected(false);
    setBackups(null);
  }

  async function handleBackup() {
    setError(null);
    setBackingUp(true);
    try {
      await backupToDrive();
      const now = new Date().toISOString();
      localStorage.setItem(LAST_DRIVE_BACKUP_KEY, now);
      setLastBackup(now);
      notifyBackup();
      // A fresh backup may have changed the list — drop any cached picker list.
      setBackups(null);
    } catch (err) {
      showError(err);
    } finally {
      setBackingUp(false);
    }
  }

  async function handleOpenPicker() {
    setError(null);
    setLoadingList(true);
    try {
      setBackups(await listDriveBackups());
    } catch (err) {
      showError(err);
    } finally {
      setLoadingList(false);
    }
  }

  async function handlePick(file: DriveFile) {
    setError(null);
    setReading(file);
    setRestoreStatus('reading');
    try {
      // Read-only: an unreadable backup is rejected here, before anything is replaced.
      const { datadir, totals } = await inspectDriveBackup(file.id);
      const current = await getDatabaseTotals().catch(() => null);
      setPending({ file, datadir, backup: totals, current });
      setRestoreStatus('confirming');
    } catch (err) {
      if (err instanceof DesktopSignInError) showError(err);
      else setError(t(restoreErrorKey(err)));
      setRestoreStatus('idle');
    } finally {
      setReading(null);
    }
  }

  async function handleRestoreConfirm() {
    if (!pending) return;
    const { datadir } = pending;
    setRestoreStatus('restoring');
    try {
      await loadDatabase(datadir);
      // The data now matches the restored Drive file exactly, so record a backup as
      // of now. Backup markers live in localStorage, NOT in the DB dump, and the
      // file's own date could be weeks old — either way a restore would otherwise
      // show "no backup yet" or fire the stale-backup nudge straight away.
      localStorage.setItem(LAST_DRIVE_BACKUP_KEY, new Date().toISOString());
      notifyBackup();
      setRestoreStatus('idle');
      alert(t('restore_success'));
      window.location.reload();
    } catch (err) {
      setError(t(restoreErrorKey(err)));
      setRestoreStatus('idle');
    } finally {
      setPending(null);
    }
  }

  if (!driveAvailable(desktop)) return null;
  const showEnded = desktop && ended && !connected;

  return (
    <section id="drive-backup" aria-label={t('drive_title')}>
      <div className="flex items-center gap-2 mb-1">
        <Cloud className="w-5 h-5 text-text-muted" aria-hidden="true" />
        <h3 className="text-base font-semibold text-text">{t('drive_title')}</h3>
      </div>
      {waiting ? null : showEnded ? (
        <div role="status" className="rounded-lg bg-warning-bg border border-warning-text/30 p-3 flex items-start gap-2.5 mb-4">
          <AlertTriangle className="w-4.5 h-4.5 text-warning-text shrink-0 mt-px" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-warning-text">{t('drive_ended_title')}</p>
            <p className="text-xs text-warning-text/90 mt-0.5">{t('drive_ended_body')}</p>
          </div>
        </div>
      ) : (
        <p className="text-text-muted text-sm mb-4">{t(desktop ? 'drive_desc_desktop' : 'drive_desc')}</p>
      )}

      {error && !waiting && <p className="text-sm text-error mb-3" role="alert">{error}</p>}

      {waiting ? (
        <>
          <div role="status" className="rounded-lg bg-surface-2 p-3 flex items-start gap-2.5 mb-3">
            <Loader2 className="w-4.5 h-4.5 shrink-0 mt-px animate-spin text-text" aria-hidden="true" />
            <div>
              <p className="text-base font-medium text-text">{t('drive_waiting_title')}</p>
              <p className="text-sm text-text-secondary mt-0.5">{t('drive_waiting_body')}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => { void reopenSignInPage(); }}>
              {t('drive_waiting_reopen')}
            </Button>
            <Button variant="ghost" onClick={() => { void cancelDesktopSignIn(); }}>
              {t('drive_waiting_cancel')}
            </Button>
          </div>
        </>
      ) : !connected ? (
        <Button variant="primary" onClick={handleConnect} disabled={connecting}>
          <Cloud className="w-4 h-4" aria-hidden="true" />
          {connecting ? t('drive_connecting') : t('drive_connect')}
        </Button>
      ) : (
        <>
          <p className="text-xs text-text-muted mb-3">
            {lastBackup ? t('drive_backup_last', { date: timestamp(lastBackup) }) : t('drive_backup_never')}
          </p>

          <div className="flex flex-wrap gap-3 mb-4">
            <Button variant="primary" onClick={handleBackup} disabled={backingUp}>
              <CloudUpload className="w-4 h-4" aria-hidden="true" />
              {backingUp ? t('drive_backing_up') : t('drive_backup_button')}
            </Button>
            <Button variant="outline" onClick={handleOpenPicker} disabled={loadingList || restoreBusy}>
              <CloudDownload className="w-4 h-4" aria-hidden="true" />
              {loadingList ? t('drive_restore_loading') : t('drive_restore_button')}
            </Button>
            <Button variant="ghost" onClick={handleDisconnect} title={t('drive_disconnect')}>
              <CloudOff className="w-4 h-4" aria-hidden="true" />
              {t('drive_disconnect')}
            </Button>
          </div>

          {desktop && (
            <p className="text-xs text-text-muted mb-4">
              {t(remembered === false ? 'drive_no_store_note' : 'drive_session_note')}
            </p>
          )}

          {backups !== null && (
            backups.length === 0 ? (
              <p className="text-sm text-text-muted">{t('drive_restore_empty')}</p>
            ) : (
              <ul className="flex flex-col gap-2" aria-label={t('drive_picker_title')}>
                {backups.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => handlePick(b)}
                      disabled={restoreBusy}
                      aria-busy={reading?.id === b.id}
                      className="w-full text-left rounded-lg border border-border px-3 py-2 hover:bg-[color:var(--color-hover-surface)] focus-ring transition-colors disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <span className="block text-sm text-text-secondary">{b.name}</span>
                      <span className="block text-xs text-text-muted">
                        {reading?.id === b.id ? t('restore_reading') : timestamp(b.modifiedTime)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}
        </>
      )}

      <ConfirmDialog
        open={restoreStatus === 'confirming' && pending != null}
        variant="calm"
        tone="danger"
        title={t('restore_confirm_title')}
        body={
          <>
            <p className="text-sm text-text-muted mb-1">{t(desktop ? 'restore_confirm_body_desktop' : 'restore_confirm_body')}</p>
            {pending && (
              <>
                <p className="text-sm font-medium text-text">{pending.file.name}</p>
                <RestoreTotalsTable current={pending.current} backup={pending.backup} backupDate={pending.file.modifiedTime} />
              </>
            )}
          </>
        }
        confirmLabel={t('restore_confirm')}
        cancelLabel={t('restore_cancel')}
        onConfirm={handleRestoreConfirm}
        // Cancel drops the downloaded backup; nothing was replaced.
        onCancel={() => { setRestoreStatus('idle'); setPending(null); }}
      />
      <RestoreProgress phase={restoreStatus === 'reading' || restoreStatus === 'restoring' ? restoreStatus : null} />
    </section>
  );
}
