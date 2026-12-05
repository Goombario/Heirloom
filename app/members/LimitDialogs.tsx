'use client';

import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Modal from '@/app/components/Modal';
import { Banner, Button, DialogActions, DialogHeader, Input, RadioRow } from '@/app/components/ui';
import { Sheet } from '@/app/components/ui/Sheet';
import { AlertTriangle } from '@/lib/icons';
import { formatMediaBytes } from '@/lib/media/format-bytes';
import type { MediaLimitMode, MemberListRow } from '@/lib/db/queries/members';
import { memberName } from './memberText';
import { limitModeOf } from './StorageTab';

/*
 * Change storage limit (#288, per person from #292) and Change default. The person
 * dialog has three radio rows (Use the default, Set their own limit, No limit), as
 * the role picker does. Lowering a limit below what they use deletes nothing and
 * only stops new uploads, and the dialog says so before Save. The phone uses the
 * same body in a sheet.
 */

const MB = 1024 * 1024;

/** Whole megabytes typed in the field, or null when it isn't a usable number. */
function parseMb(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const bytes = Math.round(n * MB);
  return bytes > 0 && bytes <= 10 * 1024 ** 4 ? bytes : null;
}

const mbText = (bytes: number) => String(Math.round((bytes / MB) * 10) / 10);

function useLimitForm(member: MemberListRow, defaultBytes: number) {
  const startMode = limitModeOf(member);
  const startBytes = startMode === 'own' ? Number(member.MediaLimitBytes) : Math.max(defaultBytes, member.StorageBytes ?? 0);
  const [mode, setMode] = useState<MediaLimitMode>(startMode);
  const [mb, setMb] = useState(mbText(startBytes));
  const bytes = mode === 'own' ? parseMb(mb) : null;
  const dirty = mode !== startMode || (mode === 'own' && bytes !== Number(member.MediaLimitBytes));
  const valid = mode !== 'own' || bytes !== null;
  const newLimit = mode === 'none' ? null : mode === 'own' ? bytes : defaultBytes;
  const over = newLimit !== null && (member.StorageBytes ?? 0) > newLimit;
  return { mode, setMode, mb, setMb, bytes, dirty, valid, newLimit, over };
}

type Form = ReturnType<typeof useLimitForm>;

function LimitChoices({ member, defaultBytes, form, padded }: {
  member: MemberListRow;
  defaultBytes: number;
  form: Form;
  /** Phone rows run to the sheet's edges. */
  padded: boolean;
}) {
  const t = useTranslations('members');
  const locale = useLocale();
  const name = memberName(member);
  const first = name.split(/\s+/)[0];
  const used = member.StorageBytes ?? 0;
  const usePct = form.newLimit ? Math.round((used / form.newLimit) * 100) : null;
  const pad = padded ? 'px-4' : '';
  return (
    <div className="grid gap-3">
      <p className={`m-0 text-sm text-text-secondary ${pad}`}>
        {t('limit_uses', { used: formatMediaBytes(used, locale) })}
        {usePct !== null && <span className="ml-1.5 font-mono text-xs text-text-muted">{usePct}%</span>}
      </p>
      <div role="radiogroup" aria-label={t('limit_title')} className={padded ? 'border-y border-border' : 'rounded-lg border border-border overflow-hidden'}>
        <RadioRow
          checked={form.mode === 'default'}
          label={t('limit_default')}
          hint={t('limit_default_hint', { size: formatMediaBytes(defaultBytes, locale) })}
          divided={false}
          onSelect={() => form.setMode('default')}
        />
        <RadioRow checked={form.mode === 'own'} label={t('limit_own')} divided onSelect={() => form.setMode('own')} />
        {form.mode === 'own' && (
          <div className="flex items-center gap-2 pl-12 pr-4 pb-3">
            <Input
              size="sm"
              inputMode="decimal"
              aria-label={t('limit_own_field')}
              value={form.mb}
              onChange={(e) => form.setMb(e.target.value)}
              wrapClassName="w-28"
              className="font-mono"
            />
            <span className="text-sm text-text-secondary">{t('limit_mb')}</span>
          </div>
        )}
        <RadioRow
          checked={form.mode === 'none'}
          label={t('limit_none')}
          hint={t('limit_none_hint')}
          divided
          onSelect={() => form.setMode('none')}
        />
      </div>
      {form.over && form.newLimit !== null && (
        <div className={pad}>
          <Banner tone="warning" icon={<AlertTriangle className="w-4 h-4" />}>
            {t('limit_over', { name: first, used: formatMediaBytes(used, locale), limit: formatMediaBytes(form.newLimit, locale) })}
          </Banner>
        </div>
      )}
      {form.mode === 'own' && !form.valid && <p className={`m-0 text-meta text-error ${pad}`} role="alert">{t('limit_invalid')}</p>}
      <p className={`m-0 text-meta text-text-muted ${pad}`}>{t('limit_note', { name: first })}</p>
    </div>
  );
}

/** Desktop: the person's limit dialog. */
export function MediaLimitDialog({ member, defaultBytes, onClose, onSave }: {
  member: MemberListRow;
  defaultBytes: number;
  onClose: () => void;
  onSave: (mode: MediaLimitMode, bytes?: number) => Promise<void>;
}) {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  const titleId = useId();
  const form = useLimitForm(member, defaultBytes);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.valid || busy) return;
    setBusy(true);
    try {
      await onSave(form.mode, form.bytes ?? undefined);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} disableClose={busy} labelledBy={titleId}>
      <form onSubmit={submit} className="bg-card rounded-panel shadow-xl overflow-hidden" noValidate>
        <div className="p-6 grid gap-4">
          <DialogHeader
            title={t('limit_title')}
            titleId={titleId}
            subtitle={t('limit_subtitle', { name: memberName(member), count: member.TreesOwned })}
            onClose={onClose}
            closeDisabled={busy}
          />
          <LimitChoices member={member} defaultBytes={defaultBytes} form={form} padded={false} />
        </div>
        <DialogActions>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{tc('cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy || !form.valid || !form.dirty}>{t('limit_save')}</Button>
        </DialogActions>
      </form>
    </Modal>
  );
}

/** Phone: the same choices in a sheet, opened from a person's Storage row. */
export function MediaLimitSheet({ member, defaultBytes, onClose, onSave }: {
  member: MemberListRow;
  defaultBytes: number;
  onClose: () => void;
  onSave: (mode: MediaLimitMode, bytes?: number) => Promise<void>;
}) {
  const t = useTranslations('members');
  const form = useLimitForm(member, defaultBytes);
  return (
    <Sheet
      open
      onClose={onClose}
      title={memberName(member)}
      dirty={form.dirty}
      saveDisabled={!form.valid}
      saveLabel={t('limit_save_short')}
      onSave={() => onSave(form.mode, form.bytes ?? undefined)}
    >
      <div className="-mx-4 pb-4">
        <div className="eyebrow px-4 pb-2">{t('limit_title')}</div>
        <LimitChoices member={member} defaultBytes={defaultBytes} form={form} padded />
      </div>
    </Sheet>
  );
}

/** Change default: one size, for everyone without their own limit. */
export function DefaultLimitDialog({ defaultBytes, onDefault, isPhone, onClose, onSave }: {
  defaultBytes: number;
  /** How many people take the default now. */
  onDefault: number;
  isPhone: boolean;
  onClose: () => void;
  onSave: (bytes: number) => Promise<void>;
}) {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  const titleId = useId();
  const [mb, setMb] = useState(mbText(defaultBytes));
  const [busy, setBusy] = useState(false);
  const bytes = parseMb(mb);
  const dirty = bytes !== defaultBytes;
  const field = (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <Input
          inputMode="decimal"
          label={t('default_field')}
          value={mb}
          onChange={(e) => setMb(e.target.value)}
          wrapClassName="w-36"
          className="font-mono"
        />
        <span className="self-end pb-2 text-sm text-text-secondary">{t('limit_mb')}</span>
      </div>
      {bytes === null && <p className="m-0 text-meta text-error" role="alert">{t('limit_invalid')}</p>}
      <p className="m-0 text-meta text-text-muted">{t('default_note', { count: onDefault })}</p>
    </div>
  );
  const save = async () => {
    if (bytes === null || busy) return;
    setBusy(true);
    try {
      await onSave(bytes);
    } finally {
      setBusy(false);
    }
  };
  if (isPhone) {
    return (
      <Sheet open onClose={onClose} title={t('default_title')} dirty={dirty} saveDisabled={bytes === null} onSave={save}>
        {field}
      </Sheet>
    );
  }
  return (
    <Modal open onClose={onClose} disableClose={busy} labelledBy={titleId}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="bg-card rounded-panel shadow-xl overflow-hidden" noValidate>
        <div className="p-6 grid gap-4">
          <DialogHeader title={t('default_title')} titleId={titleId} onClose={onClose} closeDisabled={busy} />
          {field}
        </div>
        <DialogActions>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{tc('cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy || bytes === null || !dirty}>{t('default_save')}</Button>
        </DialogActions>
      </form>
    </Modal>
  );
}
