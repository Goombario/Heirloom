'use client';

import { useId, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { DATA_MODE } from '@/lib/data';
import { isDesktopApp } from '@/lib/desktop';
import { Button, Card, Input, showErrorToast, showSuccessToast } from '@/app/components/ui';
import { AlertTriangle, HardDrive, Loader2, RotateCcw } from '@/lib/icons';
import { getOpenFailure, getServerOpenFailure, subscribeOpenFailure, clearOpenFailure, type OpenFailure } from '@/lib/db/open-failure';
import { restoreErrorKey } from '@/lib/db/restore-errors';
import { CURRENT_PG_MAJOR } from '@/lib/db/legacy-datadir';
import { handOffImport } from '@/app/import-export/recoveryHandoff';
import { openGedcomZip } from '@/lib/gedcom/zip-bundle';

/** True when the .zip holds a tree the import page can read; checked before anything is erased. */
async function isTreeZip(file: File): Promise<boolean> {
  try {
    const { default: JSZip } = await import('jszip');
    const opened = await openGedcomZip(await JSZip.loadAsync(file));
    return !('error' in opened);
  } catch {
    return false;
  }
}

/**
 * The full-page screen when the local database can't open (#294): it covers the
 * app, nav and all, and offers what fits the failure. Static and desktop builds only.
 */
export default function DatabaseRecovery() {
  const failure = useSyncExternalStore(subscribeOpenFailure, getOpenFailure, getServerOpenFailure);
  if (DATA_MODE !== 'local' || !failure) return null;
  return <RecoveryScreen failure={failure} />;
}

/** What "Copy error details" copies, and the folded details show. */
export function errorDetails(failure: OpenFailure, flavour: 'desktop' | 'static'): string {
  return [
    `Heirloom ${process.env.NEXT_PUBLIC_APP_VERSION ?? 'unknown'} (${flavour})`,
    `Engine: PGlite ${process.env.NEXT_PUBLIC_PGLITE_VERSION ?? 'unknown'} (Postgres ${CURRENT_PG_MAJOR})`,
    `Stored PG_VERSION: ${failure.storedMajor ?? 'unknown'}`,
    `Screen: ${failure.kind}`,
    `Error: ${failure.message}`,
  ].join('\n');
}

export function RecoveryScreen({ failure }: { failure: OpenFailure }) {
  const t = useTranslations('dbRecovery');
  const tOptions = useTranslations('options');
  const router = useRouter();
  const titleId = useId();
  const confirmId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const desktop = isDesktopApp();
  const where = desktop ? 'computer' : 'device';
  const [busy, setBusy] = useState<'restore' | 'erase' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [erasing, setErasing] = useState(false);
  const [typed, setTyped] = useState('');
  const details = errorDetails(failure, desktop ? 'desktop' : 'static');
  const { kind } = failure;
  const key = kind === 'no-space' ? 'no_space' : kind;
  const replaces = kind === 'still' || kind === 'damaged' || kind === 'unreadable';

  const copy = () => {
    if (!navigator.clipboard) { showErrorToast(t('copy_failed')); return; }
    void navigator.clipboard.writeText(details).then(() => showSuccessToast(t('copied')), () => showErrorToast(t('copy_failed')));
  };

  const restore = async (file: File) => {
    setBusy('restore');
    setError(null);
    try {
      const db = await import('@/lib/db/connection.pglite');
      if (file.name.toLowerCase().endsWith('.zip')) {
        // A .zip backup is a tree export with photos: check it holds a tree first,
        // then clear the storage, open a fresh database, and finish on the import
        // page with the file already chosen.
        if (!(await isTreeZip(file))) {
          setError(t('zip_invalid'));
          setBusy(null);
          return;
        }
        await db.eraseLocalDatabase();
        handOffImport(file);
        clearOpenFailure();
        db.warmDb();
        // The desktop page keeps its job in the URL; the phone page opens Add from the picked file.
        router.push('/import-export?job=add');
        setBusy(null);
        return;
      }
      await db.recoverFromBackup(file);
      clearOpenFailure();
      window.location.reload();
    } catch (err) {
      setError(tOptions(restoreErrorKey(err)));
      setBusy(null);
    }
  };

  const erase = async () => {
    setBusy('erase');
    setError(null);
    try {
      const db = await import('@/lib/db/connection.pglite');
      await db.eraseLocalDatabase();
      clearOpenFailure();
      window.location.reload();
    } catch (err) {
      setError(tOptions(restoreErrorKey(err)));
      setBusy(null);
    }
  };

  const Icon = kind === 'no-space' ? HardDrive : kind === 'reload' ? RotateCcw : AlertTriangle;
  const word = t('erase_word');

  return (
    <div className="db-recovery fixed inset-0 z-[90] overflow-y-auto grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <Card pad={false} className="w-full max-w-[520px] p-7 grid gap-4 shadow-xl">
        <span className="grid place-items-center w-11 h-11 rounded-full bg-surface-2 text-text-secondary" aria-hidden="true"><Icon className="w-5 h-5" /></span>
        <div className="grid gap-2">
          <h1 id={titleId} className="title-dialog m-0">{t(`${key}_title`, { where })}</h1>
          <p className="m-0 text-base text-text-secondary">{t(`${key}_body`, { where })}</p>
        </div>

        {error && <p role="alert" className="m-0 text-sm text-error">{error}</p>}

        <div className="flex flex-wrap gap-2">
          {kind === 'reload' && <Button variant="primary" onClick={() => window.location.reload()}>{t('reload')}</Button>}
          {kind === 'no-space' && <Button variant="primary" onClick={() => window.location.reload()}>{t('try_again')}</Button>}
          {replaces && (
            <>
              <input ref={fileRef} type="file" accept=".hlbak,.tar,.zip" className="sr-only" tabIndex={-1} aria-hidden="true"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f); }} />
              <Button variant="primary" disabled={busy != null} onClick={() => fileRef.current?.click()}
                icon={busy === 'restore' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : undefined}>
                {busy === 'restore' ? t('restoring') : t('restore')}
              </Button>
              {!erasing && <Button variant="outline" disabled={busy != null} onClick={() => setErasing(true)}>{t('start_empty')}</Button>}
            </>
          )}
          {kind === 'reload' && <Button variant="outline" onClick={copy}>{t('copy_details')}</Button>}
        </div>
        {replaces && <p className="m-0 text-meta text-text-muted">{t('restore_hint')}</p>}

        {replaces && erasing && (
          <div className="grid gap-2 border-t border-border-light pt-4">
            <label htmlFor={confirmId} className="text-sm text-text">{t('erase_confirm', { word, where })}</label>
            <Input id={confirmId} size="sm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" disabled={typed.trim().toLocaleUpperCase() !== word.toLocaleUpperCase() || busy != null} onClick={() => { void erase(); }}
                icon={busy === 'erase' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : undefined}>
                {t('erase_button')}
              </Button>
              <Button variant="ghost" disabled={busy != null} onClick={() => { setErasing(false); setTyped(''); }}>{t('cancel')}</Button>
            </div>
          </div>
        )}

        <details className="text-sm">
          <summary className="cursor-pointer text-text-secondary">{t('details')}</summary>
          <pre className="mt-2 mb-0 p-3 rounded-btn bg-surface-2 text-meta font-mono whitespace-pre-wrap break-words">{details}</pre>
          {kind !== 'reload' && <Button variant="ghost" size="sm" className="mt-2" onClick={copy}>{t('copy_details')}</Button>}
        </details>
      </Card>
    </div>
  );
}
