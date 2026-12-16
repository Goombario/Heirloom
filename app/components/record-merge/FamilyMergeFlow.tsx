'use client';

import React, { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FamilyMergeCandidate, FamilyMergeField, FamilyMergePreview, FamilyMergeSide } from '@/lib/data/types';
import { getDataClient } from '@/lib/data';
import { formatDateForDisplay } from '@/lib/date-utils';
import { getInitials } from '@/lib/utils/initials';
import { AlertTriangle } from '@/lib/icons';
import PersonAvatar from '@/app/components/PersonAvatar';
import { useLanguage } from '@/app/components/LanguageProvider';
import { useDateQualifierWords } from '@/app/components/date-input/aliases';
import { useErrorToast } from '@/app/components/useErrorToast';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { Banner, Button, cx } from '@/app/components/ui';
import type { FamilyType } from '@/lib/db/schema';
import { kindKey } from '@/app/families/view/mobile/model';
import { DoneBody, FieldRow, KeepCard, MergeFooter, MergeShell, PickFooter, PickRow, ReviewLayout, SectionHeader, type ChoiceValue } from './MergeParts';
import { childRows, chooseKeep, familyFieldBlank, mergedPartners, movingChildren, takeOf, type ChildRelation, type ChildRow, type RecordChoice, type Side } from './model';

/*
 * Merge two families (#489, ADR 0064; boards F2-F5 and F4b of
 * https://claude.ai/artifact/VsyGTKDybjsPrSY5vRxpFv): pick the other family (the
 * same partners, or one partner missing), choose the one to keep, the marriage and
 * any child linked differently in each, then the done screen. A divorce,
 * annulment or separation on either family shows a warning first: they may be two
 * marriages of the same couple, not two copies.
 */

interface PartnerLite { Id: number; FirstName: string | null; LastName: string | null; Sex?: string | null }

export interface FamilyMergeFlowProps {
  open: boolean;
  onClose: () => void;
  family: { Id: number; partners: PartnerLite[] };
  /** Skip the picker: the pair is already known (the family page's prompt). */
  otherId?: number | null;
  treeId: number | null;
  onMerged: (keptId: number) => void;
}

export function FamilyMergeFlow(props: FamilyMergeFlowProps) {
  const [opened, setOpened] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) { setWasOpen(props.open); if (props.open) setOpened((n) => n + 1); }
  if (!props.open) return null;
  return <Body key={opened} {...props} />;
}

interface FamilyChoice extends RecordChoice<FamilyMergeField> {
  /** A child linked differently in each family: whose link stays. */
  children: Record<number, Side>;
}

type Step =
  | { kind: 'pick' }
  | { kind: 'loading'; otherId: number }
  | { kind: 'review'; preview: FamilyMergePreview; choice: FamilyChoice }
  | { kind: 'done'; keptId: number; kept: string };

const sideOf = (p: FamilyMergePreview, s: Side) => (s === 'a' ? p.a : p.b);
const first = (p: PartnerLite) => p.FirstName?.trim() || p.LastName?.trim() || '';
const full = (p: PartnerLite) => [p.FirstName, p.LastName].map((v) => v?.trim()).filter(Boolean).join(' ');
const coupleShort = (partners: PartnerLite[], unknown: string) => partners.length ? partners.map(first).join(' & ') + (partners.length === 1 ? ` & ${unknown}` : '') : unknown;

function initialChoice(p: FamilyMergePreview, keep: Side): FamilyChoice {
  return { ...chooseKeep(keep, p.differing, (f, s) => familyFieldBlank(f, sideOf(p, s))), children: {} };
}

/** Both families' partners, the kept family's order first. */
function mergedPeople(p: FamilyMergePreview, keep: Side): PartnerLite[] {
  const all = [...p.a.partners, ...p.b.partners];
  const slots = mergedPartners(p, keep);
  return [slots.partner1, slots.partner2].flatMap((id) => all.filter((x) => x.Id === id).slice(0, 1));
}

function Body({ onClose, family, otherId, treeId, onMerged }: FamilyMergeFlowProps) {
  const t = useTranslations('recordMerge');
  const phone = useIsMobile();
  const { reportError } = useErrorToast();
  const titleId = useId();
  const [step, setStep] = useState<Step>(otherId ? { kind: 'loading', otherId } : { kind: 'pick' });
  const [busy, setBusy] = useState(false);
  const name = coupleShort(family.partners, t('unknown_partner'));

  const loadingId = step.kind === 'loading' ? step.otherId : null;
  useEffect(() => {
    if (loadingId == null) return;
    let live = true;
    getDataClient()
      .then((client) => client.families.previewMerge(family.Id, loadingId, treeId))
      .then((preview) => { if (live) setStep({ kind: 'review', preview, choice: initialChoice(preview, 'a') }); })
      .catch((e) => { if (live) { reportError(e); setStep({ kind: 'pick' }); } });
    return () => { live = false; };
  }, [loadingId, family.Id, treeId, reportError]);

  const merge = async () => {
    if (step.kind !== 'review' || busy) return;
    const { preview, choice } = step;
    const kept = sideOf(preview, choice.keep);
    const other = sideOf(preview, choice.keep === 'a' ? 'b' : 'a');
    setBusy(true);
    try {
      const client = await getDataClient();
      const children = Object.fromEntries(Object.entries(choice.children).map(([id, s]) => [id, s === choice.keep ? 'kept' : 'other'])) as Record<number, 'kept' | 'other'>;
      await client.families.merge({ keptId: kept.Id, otherId: other.Id, take: takeOf(choice, preview.differing), children }, treeId);
      setStep({ kind: 'done', keptId: kept.Id, kept: mergedPeople(preview, choice.keep).map(full).join(' & ') || t('unknown_partner') });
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
  let title = t('family_title');
  if (step.kind === 'pick') {
    title = t('family_pick_title', { name });
    subtitle = t('family_pick_subtitle');
    body = <FamilyPicker family={family} treeId={treeId} phone={phone} onCancel={onClose} onContinue={(id) => setStep({ kind: 'loading', otherId: id })} />;
  } else if (step.kind === 'loading') {
    body = <p className="m-0 py-10 text-center text-sm text-text-muted" role="status">{t('loading')}</p>;
  } else if (step.kind === 'review' && step.preview.blocked) {
    title = t('family_blocked_title');
    body = (
      <div className={cx('grid gap-4', !phone && 'px-8 pt-2 pb-6')}>
        <Banner tone="warning" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}>
          {t(step.preview.blocked === 'partners' ? 'family_blocked_partners' : 'family_blocked_child')}
        </Banner>
        <div className={cx('flex', phone ? 'flex-col' : 'justify-end')}>
          <Button variant="outline" size={phone ? 'lg' : 'md'} onClick={onClose}>{t('close')}</Button>
        </div>
      </div>
    );
  } else if (step.kind === 'review') {
    subtitle = t('family_subtitle');
    const { preview, choice } = step;
    const away = sideOf(preview, choice.keep === 'a' ? 'b' : 'a');
    const rows = childRows(preview, choice.keep);
    body = <FamilyReview preview={preview} choice={choice} rows={rows} phone={phone} onChange={(c) => setStep({ ...step, choice: c })} />;
    const moving = movingChildren(rows);
    const moves = [
      moving ? t('moves_children', { count: moving }) : null,
      away.Counts.events ? t('moves_events', { count: away.Counts.events }) : null,
      away.Counts.citations ? t('moves_citations', { count: away.Counts.citations }) : null,
      away.Counts.photos ? t('moves_photos', { count: away.Counts.photos }) : null,
      away.Counts.notes ? t('moves_notes', { count: away.Counts.notes }) : null,
    ].filter((m): m is string => !!m);
    const line = moves.length ? t('also_moves', { list: moves.join(', ') }) : t('moves_nothing');
    footer = <MergeFooter phone={phone} busy={busy} lines={[line, t('revert_note')]} onCancel={onClose} onMerge={merge} />;
  } else {
    body = <DoneBody phone={phone} titleId={titleId} title={t('family_done_title', { kept: step.kept })} body={t('family_done_body')} onDone={finish} />;
  }

  const wide = (step.kind === 'review' && !step.preview.blocked) || step.kind === 'loading';
  return (
    <MergeShell phone={phone} title={title} titleId={titleId} subtitle={step.kind === 'review' && phone ? null : subtitle} wide={wide} busy={busy} done={step.kind === 'done'}
      onClose={step.kind === 'done' ? finish : onClose} footer={footer}>
      {body}
    </MergeShell>
  );
}

// ---- Couple avatars ------------------------------------------------------------

function CoupleAvatars({ partners, size, treeId }: { partners: PartnerLite[]; size: number; treeId: number | null }) {
  return (
    <span className="flex shrink-0" aria-hidden>
      {partners.map((p, i) => (
        <PersonAvatar key={p.Id} as="span" decorative name={full(p)} initials={getInitials(p.FirstName, p.LastName)} sex={p.Sex ?? null} size={size} treeId={treeId}
          className={cx(i > 0 && '-ml-2.5 ring-2 ring-card')} />
      ))}
      {partners.length === 1 && (
        <span className="-ml-2.5 flex items-center justify-center rounded-full border border-dashed border-border bg-card text-meta text-text-muted" style={{ width: size, height: size }}>?</span>
      )}
    </span>
  );
}

// ---- Picker ----------------------------------------------------------------

function FamilyPicker({ family, treeId, phone, onCancel, onContinue }: {
  family: FamilyMergeFlowProps['family']; treeId: number | null; phone: boolean; onCancel: () => void; onContinue: (id: number) => void;
}) {
  const t = useTranslations('recordMerge');
  const { language } = useLanguage();
  const words = useDateQualifierWords();
  const [rows, setRows] = useState<FamilyMergeCandidate[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    getDataClient()
      .then((client) => client.families.listMergeCandidates(family.Id, treeId))
      .then((found) => {
        if (!live) return;
        setRows(found);
        const firstExact = found.find((c) => c.exact);
        if (firstExact) setPicked((p) => p ?? firstExact.Id);
      })
      .catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [family.Id, treeId]);

  const mine = new Set(family.partners.map((p) => p.Id));
  const detail = (c: FamilyMergeCandidate) => {
    const parts = [
      c.MarriageDate ? t('family_married', { date: formatDateForDisplay(c.MarriageDate, language, words) }) : null,
      t('moves_children', { count: c.children }),
    ];
    const filler = c.exact ? null : [...family.partners, ...c.partners].find((p) => !(mine.has(p.Id) && c.partners.some((x) => x.Id === p.Id)));
    if (filler && c.partners.length < family.partners.length) parts.push(t('family_fills', { name: first(filler) }));
    return parts.filter(Boolean).join(' · ');
  };
  const exact = (rows ?? []).filter((c) => c.exact);
  const partial = (rows ?? []).filter((c) => !c.exact);
  const sections = [
    { label: t('family_pick_same'), rows: exact },
    { label: t('family_pick_missing'), rows: partial },
  ];

  return (
    <>
      <div className={cx(!phone && 'px-8 pt-2 pb-2')}>
        <div role="radiogroup" aria-label={t('family_pick_group')} className="grid gap-1">
          {sections.map((sec) => sec.rows.length > 0 && (
            <React.Fragment key={sec.label}>
              <h3 className="eyebrow m-0 mt-2 mb-1">{sec.label}</h3>
              {sec.rows.map((c) => (
                <PickRow key={c.Id} phone={phone} on={picked === c.Id} icon={<CoupleAvatars partners={c.partners} size={34} treeId={treeId} />}
                  title={c.partners.length === 1 ? `${full(c.partners[0])} & ${t('unknown_partner')}` : c.partners.map(full).join(' & ')}
                  detail={detail(c)} tag={c.prompt ? t('pick_likely_tag') : null} onPick={() => setPicked(c.Id)} onChoose={() => onContinue(c.Id)} />
              ))}
            </React.Fragment>
          ))}
          {rows != null && rows.length === 0 && <p className="m-0 py-6 text-center text-sm text-text-muted">{t('family_pick_none')}</p>}
          {rows == null && <p className="m-0 py-6 text-center text-sm text-text-muted">{t('loading')}</p>}
          <p className="m-0 mt-3 text-meta text-text-muted">{t('family_pick_rule')}</p>
        </div>
      </div>
      <PickFooter phone={phone} disabled={picked == null} onCancel={onCancel} onContinue={() => { if (picked != null) onContinue(picked); }} />
    </>
  );
}

// ---- Review ----------------------------------------------------------------

const REL_TYPES = new Set(['Birth', 'Adoption', 'Foster', 'Step', 'Guardian', 'Unknown']);
const relKey = (type: string) => (REL_TYPES.has(type) ? type : 'Unknown');

function useRelationText() {
  const t = useTranslations('recordMerge');
  return (rel: ChildRelation, partners: { partner1: PartnerLite | null; partner2: PartnerLite | null }): { main: string; sub?: string } => {
    const present = (['partner1', 'partner2'] as const).filter((s) => partners[s]);
    if (present.length === 2 && rel.partner1 === rel.partner2) return { main: t(`rel_both_${relKey(rel.partner1)}`) };
    const lines = present.map((s) => t(`rel_of_${relKey(rel[s])}`, { name: first(partners[s]!) }));
    if (!lines.length) return { main: t(`rel_both_${relKey(rel.partner1)}`) };
    return { main: lines[0], sub: lines[1] };
  };
}

function FamilyReview({ preview, choice, rows, phone, onChange }: {
  preview: FamilyMergePreview; choice: FamilyChoice; rows: ChildRow[]; phone: boolean; onChange: (c: FamilyChoice) => void;
}) {
  const t = useTranslations('recordMerge');
  const { language } = useLanguage();
  const words = useDateQualifierWords();
  const tk = useTranslations('familyPhone');
  const relText = useRelationText();
  const ids = useId();
  const keepLabelId = `${ids}-keep`;
  const date = (d: string | null) => (d ? formatDateForDisplay(d, language, words) : '');
  const keepSide = choice.keep;
  const awaySide: Side = keepSide === 'a' ? 'b' : 'a';
  const people = mergedPeople(preview, keepSide);
  const slots = mergedPartners(preview, keepSide);
  const byId = (id: number | null) => (id == null ? null : people.find((p) => p.Id === id) ?? null);
  const partnerSlots = { partner1: byId(slots.partner1), partner2: byId(slots.partner2) };
  const yearOf = (d: string | null) => d?.match(/\d{4}/)?.[0] ?? null;

  const valueOf = (field: FamilyMergeField, s: FamilyMergeSide): ChoiceValue =>
    field === 'type'
      ? { main: tk(`kind_${kindKey(s.Type as FamilyType | null)}`) }
      : { main: date(s.MarriageDate) || t('no_date'), sub: s.MarriagePlace ?? undefined, sources: s.MarriageSources };

  const keepCards = (['a', 'b'] as Side[]).map((s) => {
    const side = sideOf(preview, s);
    const married = side.MarriageDate ? t('family_married', { date: date(side.MarriageDate) }) : null;
    const detail = [married, t('moves_children', { count: side.Counts.children })].filter(Boolean).join(' · ');
    return (
      <KeepCard key={s} phone={phone} on={choice.keep === s} icon={<CoupleAvatars partners={side.partners} size={40} treeId={null} />}
        title={coupleShort(side.partners, t('unknown_partner'))} detail={detail} onPick={() => onChange(initialChoice(preview, s))} />
    );
  });

  const ended = preview.ended;
  const banner = ended ? (
    <Banner tone="warning" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}>
      <strong>{t('family_ended_lead')}</strong>{' '}
      {yearOf(ended.date) ? t(`family_ended_${ended.reason}_in`, { year: yearOf(ended.date)! }) : t(`family_ended_${ended.reason}`)}{' '}
      {t('family_ended_tail')}
    </Banner>
  ) : null;

  const staticCell = (text: { main: string; sub?: string } | null, note: string) => (
    <div className={cx('flex min-h-14 flex-col gap-0.5 rounded-[10px] border border-dashed border-border px-3.5 py-3', !text && 'justify-center')}>
      {text ? (<><span className="font-medium text-text">{text.main}</span>{text.sub && <span className="text-meta text-text-muted">{text.sub}</span>}<span className="text-meta text-text-muted">{note}</span></>)
        : <span className="text-text-muted">{t('child_not_in_family')}</span>}
    </div>
  );

  const childRow = (row: ChildRow) => {
    const rowId = `${ids}-child-${row.child.Id}`;
    const name = row.child.DisplayFirstName?.trim() || row.child.FirstName?.trim() || t('unknown_partner');
    const born = yearOf(row.child.BirthDate);
    const label = (
      <div className="flex min-w-0 items-start gap-2.5">
        <PersonAvatar as="span" decorative name={name} initials={getInitials(row.child.FirstName, row.child.LastName)} sex={row.child.Sex} size={32} />
        <div className="flex min-w-0 flex-col">
          <span id={rowId} className="font-medium text-text">{name}</span>
          {born && <span className="date-mono text-meta">{t('born', { year: born })}</span>}
        </div>
      </div>
    );
    const keptText = row.kept ? relText(row.kept, partnerSlots) : null;
    const otherText = row.other ? relText(row.other, partnerSlots) : null;
    if (row.differs) {
      const picked = choice.children[row.child.Id] ?? keepSide;
      const values: Record<Side, ChoiceValue> = { a: { main: '' }, b: { main: '' } };
      values[keepSide] = keptText!;
      values[awaySide] = otherText!;
      if (phone) {
        return (
          <div key={row.child.Id} className="grid gap-2">
            <p id={rowId} className="m-0 text-sm"><span className="font-semibold text-text">{name}</span>{born && <span className="date-mono text-meta"> {t('born', { year: born })}</span>}</p>
            <FieldRow phone rowId={`${rowId}-pick`} label={name} values={values} picked={picked} hideLabel
              onPick={(s) => onChange({ ...choice, children: { ...choice.children, [row.child.Id]: s } })} />
            <p className="m-0 text-meta text-text-muted">{t('child_differs')}</p>
          </div>
        );
      }
      return (
        <div key={row.child.Id} className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-4">
          <div className="flex flex-col gap-1">{label}<span className="text-meta leading-snug text-text-muted">{t('child_differs')}</span></div>
          <FieldRow phone={phone} rowId={`${rowId}-pick`} label={name} values={values} picked={picked} hideLabel
            onPick={(s) => onChange({ ...choice, children: { ...choice.children, [row.child.Id]: s } })} />
        </div>
      );
    }
    if (phone) {
      const what = row.kept && row.other ? t('child_becomes_one_short') : row.kept ? t('child_stays_short') : t('child_moves_short');
      return (
        <p key={row.child.Id} className="m-0 text-base">
          <span className="text-text">{name}</span>{born && <span className="date-mono text-meta"> {t('born', { year: born })}</span>}
          <span className="text-text-muted"> · {what}</span>
        </p>
      );
    }
    const cells: Record<Side, React.ReactNode> = { a: null, b: null };
    cells[keepSide] = staticCell(keptText, t('child_stays'));
    cells[awaySide] = staticCell(row.kept ? null : otherText, t('child_moves'));
    if (row.kept && row.other) cells[awaySide] = staticCell(otherText, t('child_becomes_one'));
    return (
      <div key={row.child.Id} className="grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-x-4">
        {label}
        {cells.a}{cells.b}
      </div>
    );
  };

  const matchKey = preview.differing.includes('type') ? 'family_partners_match' : 'family_partners_type_match';
  const matchAside = t(phone ? `${matchKey}_short` : matchKey);
  return (
    <ReviewLayout phone={phone} keepLabelId={keepLabelId} keepCards={keepCards} banner={banner}
      header={<SectionHeader phone={phone} title={t('fields_differ')} aside={matchAside} />}>
      {preview.differing.length === 0 && <p className="m-0 text-sm text-text-muted">{t('fields_all_match')}</p>}
      {preview.differing.map((field) => (
        <FieldRow key={field} phone={phone} rowId={`${ids}-${field}`} label={t(`family_field_${field}`)} hint={field === 'marriage' ? t('family_hint_marriage') : undefined}
          values={{ a: valueOf(field, preview.a), b: valueOf(field, preview.b) }}
          picked={choice.picks[field] ?? choice.keep}
          onPick={(s) => onChange({ ...choice, picks: { ...choice.picks, [field]: s } })} />
      ))}
      {rows.length > 0 && (
        <>
          <SectionHeader phone={phone} title={t('children')} aside={t(phone ? 'children_after_short' : 'children_after', { count: rows.length })} />
          {rows.map(childRow)}
        </>
      )}
    </ReviewLayout>
  );
}
