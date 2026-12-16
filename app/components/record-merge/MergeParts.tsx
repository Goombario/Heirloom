'use client';

import React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Check } from '@/lib/icons';
import Modal from '@/app/components/Modal';
import { Button, DialogHeader, ScrollArea, buttonClass, cx } from '@/app/components/ui';
import { Sheet } from '@/app/components/ui/Sheet';
import type { Side } from './model';

/*
 * The pieces the source and family merge dialogs share (#489), drawn like the
 * person merge (#28): a dialog on the desktop and a sheet on the phone, keep cards,
 * one radio row per differing field, the "Also moves" footer and the done screen.
 */

/** A phone sheet footer that sticks to the sheet's very bottom: the sheet's scroll area
 *  has bottom padding (1.5rem + safe area), which would otherwise show content below it. */
export const PHONE_FOOTER_STYLE: React.CSSProperties = {
  bottom: 'calc(-1.5rem - env(safe-area-inset-bottom, 0px))',
  marginBottom: 'calc(-1.5rem - env(safe-area-inset-bottom, 0px))',
  paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))',
};

export function MergeShell({ phone, title, titleId, subtitle, wide, busy, done, onClose, footer, children }: {
  phone: boolean;
  title: string;
  titleId: string;
  subtitle?: React.ReactNode;
  wide: boolean;
  busy: boolean;
  done: boolean;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (phone) {
    return (
      <Sheet open onClose={onClose} title={title} size="full">
        {subtitle && <p className="m-0 mb-3 text-sm text-text-muted">{subtitle}</p>}
        {children}
        {footer}
      </Sheet>
    );
  }
  return (
    <Modal open onClose={onClose} size={wide ? 'wide' : 'form'} labelledBy={titleId} disableClose={busy}>
      <div className="flex max-h-[calc(100dvh-64px)] flex-col overflow-hidden rounded-panel border border-border bg-card shadow-xl">
        {!done && (
          <DialogHeader
            className={cx('px-8 pt-6', wide ? 'border-b border-border pb-4' : 'pb-2')}
            title={title}
            titleId={titleId}
            subtitle={subtitle && <span className="block max-w-[640px]">{subtitle}</span>}
            onClose={onClose}
            closeDisabled={busy}
          />
        )}
        <ScrollArea className="min-h-0 flex-1">{children}</ScrollArea>
        {footer}
      </div>
    </Modal>
  );
}

/** One record to keep or merge away. */
export function KeepCard({ phone, on, icon, title, detail, onPick }: {
  phone: boolean;
  on: boolean;
  icon: React.ReactNode;
  title: string;
  detail: React.ReactNode;
  onPick: () => void;
}) {
  const t = useTranslations('personMerge');
  if (phone) {
    return (
      <button type="button" role="radio" aria-checked={on} onClick={onPick}
        className="merge-choice focus-ring flex w-full cursor-pointer items-start gap-3 rounded-[10px] px-3.5 py-3 text-left">
        <span className="merge-dot mt-0.5" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-text">{title}</span>
          <span className="block text-meta text-text-muted">{detail}</span>
        </span>
      </button>
    );
  }
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick}
      className="merge-choice focus-ring flex w-full cursor-pointer items-center gap-3 rounded-[12px] p-4 text-left">
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="serif truncate text-lg text-text">{title}</span>
        <span className="text-sm text-text-muted">{detail}</span>
      </span>
      <span className={cx('inline-flex h-[22px] shrink-0 items-center rounded-full px-2.5 text-meta font-semibold', on ? 'bg-primary text-white' : 'bg-surface-2 text-text-secondary')}>
        {on ? t('tag_keep') : t('tag_away')}
      </span>
    </button>
  );
}

export interface ChoiceValue { main: string; sub?: string; sources?: number }

/** One differing field: its label and hint, then the two values as radios. */
export function FieldRow({ phone, rowId, label, hint, values, picked, onPick, hideLabel }: {
  phone: boolean;
  rowId: string;
  label: string;
  hint?: string;
  /** The label is drawn beside the row by the caller (a child's name); only the radios show. */
  hideLabel?: boolean;
  values: Record<Side, ChoiceValue>;
  picked: Side;
  onPick: (s: Side) => void;
}) {
  const t = useTranslations('personMerge');
  const option = (s: Side) => {
    const v = values[s];
    return (
      <button key={s} type="button" role="radio" aria-checked={picked === s} aria-describedby={rowId} onClick={() => onPick(s)}
        className={cx('merge-choice focus-ring flex w-full cursor-pointer items-start gap-3 rounded-[10px] px-3.5 py-3 text-left', !phone && 'min-h-14')}>
        <span className="merge-dot mt-px" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words font-medium text-text">{v.main}</span>
          {v.sub && <span className="text-meta text-text-muted">{v.sub}</span>}
        </span>
        {v.sources != null && v.sources > 0 && (
          <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-surface-2 px-2 text-xs font-medium text-text-secondary">{t('sources', { count: v.sources })}</span>
        )}
      </button>
    );
  };
  if (hideLabel) {
    return (
      <div role="radiogroup" aria-labelledby={rowId} className={cx('grid gap-2', !phone && 'grid-cols-2 gap-x-4')}>
        <span id={rowId} className="sr-only">{label}</span>
        {option('a')}
        {option('b')}
      </div>
    );
  }
  if (phone) {
    return (
      <div role="radiogroup" aria-labelledby={rowId} className="grid gap-2">
        <h4 id={rowId} className="m-0 text-sm font-semibold text-text">{label}</h4>
        {option('a')}
        {option('b')}
        {hint && <p className="m-0 text-meta text-text-muted">{hint}</p>}
      </div>
    );
  }
  return (
    <div role="radiogroup" aria-labelledby={rowId} className="grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-x-4">
      <div className="flex flex-col justify-center gap-0.5 pl-0.5">
        <span id={rowId} className="font-medium text-text">{label}</span>
        {hint && <span className="text-meta leading-snug text-text-muted">{hint}</span>}
      </div>
      {option('a')}
      {option('b')}
    </div>
  );
}

/** The review's layout: the keep cards, the header of the fields that differ, then the rows. */
export function ReviewLayout({ phone, keepLabelId, keepCards, banner, header, children }: {
  phone: boolean;
  keepLabelId: string;
  keepCards: React.ReactNode;
  banner?: React.ReactNode;
  header: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations('personMerge');
  if (phone) {
    return (
      <div className="grid gap-4 pb-4">
        {banner}
        <div role="radiogroup" aria-labelledby={keepLabelId} className="grid gap-2">
          <h3 id={keepLabelId} className="eyebrow m-0">{t('keep')}</h3>
          {keepCards}
        </div>
        {header}
        {children}
      </div>
    );
  }
  return (
    <>
      {banner && <div className="px-8 pt-5">{banner}</div>}
      <div className="grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-x-4 gap-y-2.5 px-8 pt-5">
        <div className="flex flex-col justify-center"><span id={keepLabelId} className="eyebrow">{t('keep')}</span></div>
        <div role="radiogroup" aria-labelledby={keepLabelId} className="col-span-2 grid grid-cols-2 gap-x-4">
          {keepCards}
        </div>
        <div className="col-span-3">{header}</div>
      </div>
      <div className="flex flex-col gap-2.5 px-8 pt-2.5 pb-2">{children}</div>
    </>
  );
}

/** "Fields that differ" with how many match, as one header line. */
export function SectionHeader({ phone, title, aside }: { phone: boolean; title: string; aside?: string | null }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-3 border-t border-border pt-4', !phone && 'mt-2.5')}>
      <h3 className={phone ? 'eyebrow m-0' : 'm-0 text-md font-semibold text-text'}>{title}</h3>
      {aside && <span className="text-meta text-text-muted">{aside}</span>}
    </div>
  );
}

export function MergeFooter({ phone, lines, busy, onCancel, onMerge }: { phone: boolean; lines: string[]; busy: boolean; onCancel: () => void; onMerge: () => void }) {
  const t = useTranslations('personMerge');
  if (phone) {
    return (
      <div className="sticky -mx-4 grid gap-2 border-t border-border bg-card px-4 pt-3" style={PHONE_FOOTER_STYLE}>
        {lines.map((l) => <p key={l} className="m-0 text-meta text-text-muted">{l}</p>)}
        <Button variant="primary" size="lg" block disabled={busy} onClick={onMerge}>{busy ? t('merging') : t('merge')}</Button>
      </div>
    );
  }
  return (
    <div className="mt-3.5 flex items-center justify-between gap-6 border-t border-border px-8 pt-4 pb-6">
      <div className="flex max-w-[600px] flex-col gap-0.5 text-sm text-text-muted">
        {lines.map((l) => <span key={l}>{l}</span>)}
      </div>
      <div className="flex shrink-0 gap-2">
        <Button variant="outline" onClick={onCancel} disabled={busy}>{t('cancel')}</Button>
        <Button variant="primary" onClick={onMerge} disabled={busy}>{busy ? t('merging') : t('merge')}</Button>
      </div>
    </div>
  );
}

/** The picker's footer: Cancel and Continue. */
export function PickFooter({ phone, disabled, onCancel, onContinue }: { phone: boolean; disabled: boolean; onCancel: () => void; onContinue: () => void }) {
  const t = useTranslations('personMerge');
  return (
    <div className={cx('flex items-center justify-end gap-2', phone ? 'sticky bg-card pt-3' : 'mt-3 border-t border-border px-8 py-4')} style={phone ? PHONE_FOOTER_STYLE : undefined}>
      {!phone && <Button variant="outline" onClick={onCancel}>{t('cancel')}</Button>}
      <Button variant="primary" size={phone ? 'lg' : 'md'} block={phone} disabled={disabled} onClick={onContinue}>{t('continue')}</Button>
    </div>
  );
}

export function DoneBody({ phone, titleId, title, body, onDone, children }: {
  phone: boolean; titleId: string; title: string; body: string; onDone: () => void; children?: React.ReactNode;
}) {
  const t = useTranslations('personMerge');
  return (
    <div className={cx('flex flex-col items-center gap-3.5 text-center', phone ? 'py-8' : 'px-12 pt-12 pb-10')}>
      <span className="flex h-13 w-13 items-center justify-center rounded-full bg-success-bg text-success" aria-hidden>
        <Check className="h-6 w-6" />
      </span>
      <h2 id={titleId} className="title-dialog m-0">{title}</h2>
      <p className="m-0 max-w-[560px] text-sm text-text-muted">{body}</p>
      {children}
      <div className={cx('mt-2.5 flex gap-2', phone && 'w-full flex-col-reverse')}>
        <Link href="/audit" className={buttonClass({ variant: 'outline', size: phone ? 'lg' : 'md' })}>{t('open_audit')}</Link>
        <Button variant="primary" size={phone ? 'lg' : 'md'} onClick={onDone}>{t('done')}</Button>
      </div>
    </div>
  );
}

/** A picker row: a radio with an icon, a title, a detail line and an optional tag. */
export function PickRow({ phone, on, icon, title, detail, tag, onPick, onChoose }: {
  phone: boolean; on: boolean; icon: React.ReactNode; title: string; detail: string; tag?: string | null; onPick: () => void; onChoose: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} onDoubleClick={onChoose}
      className={cx('merge-choice focus-ring flex w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 text-left', !on && 'border-transparent')}>
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-text">{title}</span>
        <span className="truncate text-meta text-text-muted">{detail}</span>
      </span>
      {tag && !phone && <span className="shrink-0 text-meta text-text-muted">{tag}</span>}
    </button>
  );
}
