'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { SourceMergeField, SourceMergePreview, SourceMergeSide } from '@/lib/data/types';
import type { SourceWithCitationCount } from '@/lib/db/queries/sources';
import { getDataClient } from '@/lib/data';
import { sourceDuplicateReason } from '@/lib/library/source-duplicates';
import { foldForSearch } from '@/lib/utils/search-fold';
import { Search } from '@/lib/icons';
import { useErrorToast } from '@/app/components/useErrorToast';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { cx, fieldClass } from '@/app/components/ui';
import { SourceTypeIcon, sourceTypeLabel } from '@/app/library/sourceTypes';
import { DoneBody, FieldRow, KeepCard, MergeFooter, MergeShell, PickFooter, PickRow, ReviewLayout, SectionHeader, type ChoiceValue } from './MergeParts';
import { chooseKeep, sourceFieldBlank, sourceMatchingCount, takeOf, type RecordChoice, type Side } from './model';

/*
 * Merge two sources (#489, ADR 0064; boards S1-S5 of
 * https://claude.ai/artifact/VsyGTKDybjsPrSY5vRxpFv): pick the other source, choose
 * the one to keep and each value that differs, then the done screen.
 */

export interface SourceMergeFlowProps {
  open: boolean;
  onClose: () => void;
  source: { Id: number; Title: string | null };
  /** Skip the picker: the pair is already known (the Likely duplicates view). */
  otherId?: number | null;
  treeId: number | null;
  /** The merge is saved: the kept source's id. */
  onMerged: (keptId: number) => void;
}

export function SourceMergeFlow(props: SourceMergeFlowProps) {
  const [opened, setOpened] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) { setWasOpen(props.open); if (props.open) setOpened((n) => n + 1); }
  if (!props.open) return null;
  return <Body key={opened} {...props} />;
}

type Step =
  | { kind: 'pick' }
  | { kind: 'loading'; otherId: number }
  | { kind: 'review'; preview: SourceMergePreview; choice: RecordChoice<SourceMergeField> }
  | { kind: 'done'; keptId: number; kept: string };

const sideOf = (p: SourceMergePreview, s: Side) => (s === 'a' ? p.a : p.b);
const initialChoice = (p: SourceMergePreview, keep: Side) =>
  chooseKeep(keep, p.differing, (f, s) => sourceFieldBlank(f, sideOf(p, s)));

function Body({ onClose, source, otherId, treeId, onMerged }: SourceMergeFlowProps) {
  const t = useTranslations('recordMerge');
  const tl = useTranslations('library');
  const phone = useIsMobile();
  const { reportError } = useErrorToast();
  const titleId = useId();
  const [step, setStep] = useState<Step>(otherId ? { kind: 'loading', otherId } : { kind: 'pick' });
  const [busy, setBusy] = useState(false);
  const name = source.Title?.trim() || tl('untitled_source');

  const loadingId = step.kind === 'loading' ? step.otherId : null;
  useEffect(() => {
    if (loadingId == null) return;
    let live = true;
    getDataClient()
      .then((client) => client.sources.previewMerge(source.Id, loadingId, treeId))
      .then((preview) => { if (live) setStep({ kind: 'review', preview, choice: initialChoice(preview, 'a') }); })
      .catch((e) => { if (live) { reportError(e); setStep({ kind: 'pick' }); } });
    return () => { live = false; };
  }, [loadingId, source.Id, treeId, reportError]);

  const merge = async () => {
    if (step.kind !== 'review' || busy) return;
    const { preview, choice } = step;
    const kept = sideOf(preview, choice.keep);
    const other = sideOf(preview, choice.keep === 'a' ? 'b' : 'a');
    setBusy(true);
    try {
      const client = await getDataClient();
      await client.sources.merge({ keptId: kept.Id, otherId: other.Id, take: takeOf(choice, preview.differing) }, treeId);
      const titleSide = (choice.picks.title ?? choice.keep) === choice.keep ? kept : other;
      setStep({ kind: 'done', keptId: kept.Id, kept: titleSide.Title?.trim() || tl('untitled_source') });
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  };

  const finish = () => { if (step.kind === 'done') onMerged(step.keptId); else onClose(); };

  let body: React.ReactNode;
  let footer: React.ReactNode = null;
  let subtitle: React.ReactNode = null;
  let title = t('source_title');
  if (step.kind === 'pick') {
    title = t('source_pick_title', { name });
    subtitle = t('source_pick_subtitle');
    body = <SourcePicker source={source} treeId={treeId} phone={phone} onCancel={onClose} onContinue={(id) => setStep({ kind: 'loading', otherId: id })} />;
  } else if (step.kind === 'loading') {
    body = <p className="m-0 py-10 text-center text-sm text-text-muted" role="status">{t('loading')}</p>;
  } else if (step.kind === 'review') {
    subtitle = t('source_subtitle');
    const { preview, choice } = step;
    const away = sideOf(preview, choice.keep === 'a' ? 'b' : 'a');
    body = <SourceReview preview={preview} choice={choice} phone={phone} onChange={(c) => setStep({ ...step, choice: c })} />;
    const moves = [
      away.Counts.citations ? t('moves_citations', { count: away.Counts.citations }) : null,
      away.Counts.photos ? t('moves_photos', { count: away.Counts.photos }) : null,
      away.Counts.notes ? t('moves_notes', { count: away.Counts.notes }) : null,
    ].filter((m): m is string => !!m);
    const line = moves.length ? `${t('also_moves', { list: moves.join(', ') })} ${away.Counts.citations ? t('source_citations_combine') : ''}`.trim() : t('moves_nothing');
    footer = <MergeFooter phone={phone} busy={busy} lines={[line, t('revert_note')]} onCancel={onClose} onMerge={merge} />;
  } else {
    body = <DoneBody phone={phone} titleId={titleId} title={t('source_done_title', { kept: step.kept })} body={t('source_done_body', { kept: step.kept })} onDone={finish} />;
  }

  const wide = step.kind === 'review' || step.kind === 'loading';
  return (
    <MergeShell phone={phone} title={title} titleId={titleId} subtitle={step.kind === 'review' && phone ? null : subtitle} wide={wide} busy={busy} done={step.kind === 'done'}
      onClose={step.kind === 'done' ? finish : onClose} footer={footer}>
      {body}
    </MergeShell>
  );
}

// ---- Picker ----------------------------------------------------------------

const sourceIcon = (type: string | null) => (
  <span aria-hidden="true" className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md bg-card-alt text-text-muted">
    <SourceTypeIcon sourceType={type} size={17} strokeWidth={1.5} />
  </span>
);

function SourcePicker({ source, treeId, phone, onCancel, onContinue }: {
  source: SourceMergeFlowProps['source']; treeId: number | null; phone: boolean; onCancel: () => void; onContinue: (id: number) => void;
}) {
  const t = useTranslations('recordMerge');
  const tl = useTranslations('library');
  const [all, setAll] = useState<SourceWithCitationCount[] | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    getDataClient()
      .then((client) => client.sources.list<SourceWithCitationCount>({ treeId, withCounts: true }))
      .then(({ sources }) => { if (live) setAll(sources); })
      .catch(() => { if (live) setAll([]); });
    return () => { live = false; };
  }, [treeId]);

  const self = all?.find((s) => s.Id === source.Id) ?? null;
  const { likely, byAuthor } = useMemo(() => {
    if (!all || !self) return { likely: [] as { s: SourceWithCitationCount; tag: string }[], byAuthor: [] as SourceWithCitationCount[] };
    const likelyRows = all.flatMap((s) => {
      const reason = s.Id === self.Id ? null : sourceDuplicateReason(self, s);
      return reason ? [{ s, tag: t(`reason_${reason}`) }] : [];
    });
    const author = foldForSearch(self.Author?.trim() ?? '');
    const sameAuthor = author ? all.filter((s) => s.Id !== self.Id && !likelyRows.some((l) => l.s.Id === s.Id) && foldForSearch(s.Author?.trim() ?? '') === author) : [];
    return { likely: likelyRows.slice(0, 5), byAuthor: sameAuthor.slice(0, 8) };
  }, [all, self, t]);

  const current = picked ?? likely[0]?.s.Id ?? null;

  const q = foldForSearch(query.trim());
  const found = q && all ? all.filter((s) => s.Id !== source.Id && [s.Title, s.Author, s.RepositoryName].some((v) => v && foldForSearch(v).includes(q))).slice(0, 20) : [];
  const sections: { label: string; rows: { s: SourceWithCitationCount; tag?: string }[] }[] = q
    ? [{ label: t('pick_matches'), rows: found.map((s) => ({ s })) }]
    : [
      ...(likely.length ? [{ label: t('pick_likely'), rows: likely }] : []),
      ...(byAuthor.length ? [{ label: t('source_pick_author', { author: self?.Author?.trim() ?? '' }), rows: byAuthor.map((s) => ({ s })) }] : []),
    ];
  const empty = sections.every((s) => s.rows.length === 0);
  const detail = (s: SourceWithCitationCount) => [s.Author, s.RepositoryName, t('moves_citations', { count: s.citationCount ?? 0 })].filter(Boolean).join(' · ');

  return (
    <>
      <div className={cx(!phone && 'px-8 pt-2 pb-2')}>
        <label className="relative block">
          <span className="sr-only">{t('source_pick_search')}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
          <input type="search" value={query} autoComplete="off" placeholder={t('source_pick_search')} onChange={(e) => setQuery(e.target.value)}
            className={cx(fieldClass(), 'w-full pl-9', phone ? 'min-h-11' : 'min-h-10')} />
        </label>
        <div role="radiogroup" aria-label={t('source_pick_group')} className="mt-3 grid gap-1">
          {sections.map((sec) => sec.rows.length > 0 && (
            <React.Fragment key={sec.label}>
              <h3 className="eyebrow m-0 mt-2 mb-1">{sec.label}</h3>
              {sec.rows.map(({ s, tag }) => (
                <PickRow key={s.Id} phone={phone} on={current === s.Id} icon={sourceIcon(s.Type)} title={s.Title?.trim() || tl('untitled_source')}
                  detail={detail(s)} tag={tag} onPick={() => setPicked(s.Id)} onChoose={() => onContinue(s.Id)} />
              ))}
            </React.Fragment>
          ))}
          {empty && (
            <p className="m-0 py-6 text-center text-sm text-text-muted">{all == null ? t('loading') : q ? t('source_pick_none') : t('source_pick_hint')}</p>
          )}
        </div>
      </div>
      <PickFooter phone={phone} disabled={current == null} onCancel={onCancel} onContinue={() => { if (current != null) onContinue(current); }} />
    </>
  );
}

// ---- Review ----------------------------------------------------------------

const SOURCE_HINT: Partial<Record<SourceMergeField, string>> = { title: 'source_hint_title', repository: 'source_hint_repository' };

function SourceReview({ preview, choice, phone, onChange }: {
  preview: SourceMergePreview; choice: RecordChoice<SourceMergeField>; phone: boolean; onChange: (c: RecordChoice<SourceMergeField>) => void;
}) {
  const t = useTranslations('recordMerge');
  const tl = useTranslations('library');
  const ids = useId();
  const keepLabelId = `${ids}-keep`;
  const matching = sourceMatchingCount(preview.a, preview.b, preview.differing);
  const none = t('empty_value');
  const clip = (v: string | null) => {
    const text = v?.trim() ?? '';
    return text.length > 140 ? `${text.slice(0, 140)}…` : text;
  };

  const valueOf = (field: SourceMergeField, s: SourceMergeSide): ChoiceValue => {
    switch (field) {
      case 'title': return { main: s.Title?.trim() || tl('untitled_source') };
      case 'type': return { main: sourceTypeLabel(s.Type, tl) };
      case 'author': return { main: s.Author?.trim() || none };
      case 'published': return { main: s.PublicationInfo?.trim() || none };
      case 'repository': return {
        main: s.Repository?.trim() || t('source_no_repository'),
        sub: s.CallNumber?.trim() ? t('source_call_number', { number: s.CallNumber.trim() }) : t('source_no_call_number'),
      };
      case 'abbreviation': return { main: s.Abbreviation?.trim() || none };
      case 'text': return { main: clip(s.Text) || none };
      case 'contents': return { main: clip(s.Contents) || none };
    }
  };

  const keepCards = (['a', 'b'] as Side[]).map((s) => {
    const side = sideOf(preview, s);
    const detail = `${sourceTypeLabel(side.Type, tl)} · ${t('moves_citations', { count: side.Counts.citations })}`;
    return (
      <KeepCard key={s} phone={phone} on={choice.keep === s} icon={sourceIcon(side.Type)} title={side.Title?.trim() || tl('untitled_source')}
        detail={detail} onPick={() => onChange(initialChoice(preview, s))} />
    );
  });

  return (
    <ReviewLayout phone={phone} keepLabelId={keepLabelId} keepCards={keepCards}
      header={<SectionHeader phone={phone} title={t('fields_differ')} aside={preview.differing.length > 0 && matching > 0 ? t(phone ? 'fields_match_short' : 'fields_match', { count: matching }) : null} />}>
      {preview.differing.length === 0 && <p className="m-0 text-sm text-text-muted">{t('fields_all_match')}</p>}
      {preview.differing.map((field) => (
        <FieldRow key={field} phone={phone} rowId={`${ids}-${field}`} label={t(`source_field_${field}`)} hint={SOURCE_HINT[field] ? t(SOURCE_HINT[field]!) : undefined}
          values={{ a: valueOf(field, preview.a), b: valueOf(field, preview.b) }}
          picked={choice.picks[field] ?? choice.keep}
          onPick={(s) => onChange({ ...choice, picks: { ...choice.picks, [field]: s } })} />
      ))}
    </ReviewLayout>
  );
}
