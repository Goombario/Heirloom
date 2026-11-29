'use client';

import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { DATA_MODE } from '@/lib/data';
import Modal from '@/app/components/Modal';
import { Button, Card, cx } from '@/app/components/ui';
import { Check, HardDrive, Loader2 } from '@/lib/icons';
import { getServerUpgradeStatus, getUpgradeStatus, subscribeUpgradeStatus, UPGRADE_STEPS, type UpgradeStatus } from '@/lib/db/upgrade-status';

/** An update quicker than this never shows the card, so a small schema bump doesn't flash. */
export const SHOW_AFTER_MS = 500;
/** How long "Updated" stays before the card fades. */
export const DONE_FOR_MS = 1500;
const FADE_MS = 250;

/**
 * The app-wide card while the local database updates for a new version (#283,
 * option A): centred over the dimmed app and blocking it until the update ends.
 * Static and desktop builds only; the hosted server updates its own schema.
 */
export default function DatabaseUpdateCard() {
  const status = useSyncExternalStore(subscribeUpgradeStatus, getUpgradeStatus, getServerUpgradeStatus);
  return DATA_MODE === 'local' ? <UpdateCard status={status} /> : null;
}

export function UpdateCard({ status }: { status: UpgradeStatus }) {
  const t = useTranslations('dbUpdate');
  const titleId = useId();
  const bodyId = useId();
  // Shown: the update outlasted SHOW_AFTER_MS. Then 'done' holds "Updated", and 'fading' leaves.
  const [phase, setPhase] = useState<'hidden' | 'shown' | 'done' | 'fading'>('hidden');
  const busy = status.state === 'updating' || status.state === 'waiting';

  useEffect(() => {
    if (status.state === 'no-space') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the store just said so
      setPhase('shown');
      return;
    }
    if (busy) {
      if (phase !== 'hidden') return;
      const timer = setTimeout(() => setPhase('shown'), SHOW_AFTER_MS);
      return () => clearTimeout(timer);
    }
    if (status.state === 'done' && phase === 'shown') {
      setPhase('done');
      return;
    }
    if (status.state === 'idle' && phase === 'shown') setPhase('hidden');
  }, [status.state, busy, phase]);

  useEffect(() => {
    if (phase === 'done') {
      const timer = setTimeout(() => setPhase('fading'), DONE_FOR_MS);
      return () => clearTimeout(timer);
    }
    if (phase === 'fading') {
      const timer = setTimeout(() => setPhase('hidden'), FADE_MS);
      return () => clearTimeout(timer);
    }
  }, [phase]);

  if (phase === 'hidden') return null;
  const step = status.state === 'updating' ? status.step : undefined;
  const finished = phase === 'done' || phase === 'fading';

  let title: string;
  let body: string | null = null;
  if (finished) title = t('updated');
  else if (status.state === 'waiting') { title = t('waiting_title'); body = t('waiting_body'); }
  else if (status.state === 'no-space') { title = t('no_space_title'); body = t('no_space_body'); }
  else { title = t('updating_title'); body = t('updating_body'); }

  // Nothing closes it: the app behind isn't safe to use until the update ends.
  return (
    <Modal open onClose={() => {}} disableClose size="sm" labelledBy={titleId} describedBy={body ? bodyId : undefined} elevated>
      <Card pad={false} className={cx('shadow-xl p-6 grid gap-3 justify-items-center text-center transition-opacity duration-[250ms]', phase === 'fading' && 'opacity-0')}>
        <span className="grid place-items-center w-11 h-11 rounded-full bg-surface-2 text-text-secondary" aria-hidden="true">
          {finished ? <Check className="w-5 h-5 text-success" />
            : status.state === 'no-space' ? <HardDrive className="w-5 h-5" />
              : <Loader2 className="w-5 h-5 animate-spin" />}
        </span>
        <h2 id={titleId} className="title-dialog m-0" role="status">{title}</h2>
        {body && <p id={bodyId} className="m-0 text-sm text-text-secondary">{body}</p>}
        {!finished && step != null && (
          <div className="w-full grid gap-1.5 mt-1">
            <div className="h-1.5 w-full rounded-full bg-surface-2 overflow-hidden" role="progressbar"
              aria-label={t('step', { step, total: UPGRADE_STEPS })} aria-valuemin={0} aria-valuemax={UPGRADE_STEPS} aria-valuenow={step - 1}>
              <div className="h-full rounded-full bg-segment-on transition-[width] duration-300" style={{ width: `${((step - 1) / UPGRADE_STEPS) * 100 + 100 / UPGRADE_STEPS / 2}%` }} />
            </div>
            <span className="text-meta text-text-muted font-mono">{t('step', { step, total: UPGRADE_STEPS })}</span>
          </div>
        )}
        {status.state === 'no-space' && !finished && (
          <Button variant="primary" className="mt-1" onClick={() => window.location.reload()}>{t('try_again')}</Button>
        )}
      </Card>
    </Modal>
  );
}
