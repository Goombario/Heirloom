/*
 * The source and family merge dialogs' model (#489, ADR 0064). Pure: no React, no DOM.
 */

import type { FamilyChildView, FamilyMergeField, FamilyMergePreview, FamilyMergeSide, SourceMergeField, SourceMergeSide } from '@/lib/data/types';
import { mapRelationships, planSlots, type Partners, type Slot } from '@/lib/merge/family-slots';

export type Side = 'a' | 'b';
const otherSide = (s: Side): Side => (s === 'a' ? 'b' : 'a');

export interface RecordChoice<F extends string> {
  keep: Side;
  picks: Partial<Record<F, Side>>;
}

/**
 * Picking the record to keep resets each field to that record's value, unless it
 * is empty there and the other record has one (the board's "fill blanks").
 */
export function chooseKeep<F extends string>(keep: Side, differing: readonly F[], isBlank: (field: F, side: Side) => boolean): RecordChoice<F> {
  const other = otherSide(keep);
  return { keep, picks: Object.fromEntries(differing.map((f) => [f, isBlank(f, keep) && !isBlank(f, other) ? other : keep])) as Partial<Record<F, Side>> };
}

/** Every differing field's side, as the request's `take` (explicit, so the server's default never overrides a pick). */
export function takeOf<F extends string>(choice: RecordChoice<F>, differing: readonly F[]): Partial<Record<F, 'kept' | 'other'>> {
  return Object.fromEntries(differing.map((f) => [f, (choice.picks[f] ?? choice.keep) === choice.keep ? 'kept' : 'other'])) as Partial<Record<F, 'kept' | 'other'>>;
}

// ---- Sources ---------------------------------------------------------------

const SOURCE_FIELD_BLANK: Record<SourceMergeField, (s: SourceMergeSide) => boolean> = {
  title: (s) => !s.Title?.trim(),
  type: (s) => !s.Type,
  author: (s) => !s.Author?.trim(),
  published: (s) => !s.PublicationInfo?.trim(),
  repository: (s) => !s.Repository?.trim() && !s.CallNumber?.trim(),
  abbreviation: (s) => !s.Abbreviation?.trim(),
  text: (s) => !s.Text?.trim(),
  contents: (s) => !s.Contents?.trim(),
};

export const sourceFieldBlank = (field: SourceMergeField, side: SourceMergeSide) => SOURCE_FIELD_BLANK[field](side);

/** Fields with a value that is the same on both sides (blank on both doesn't count as a match). */
export const sourceMatchingCount = (a: SourceMergeSide, b: SourceMergeSide, differing: readonly SourceMergeField[]) =>
  (Object.keys(SOURCE_FIELD_BLANK) as SourceMergeField[])
    .filter((f) => !differing.includes(f) && !(SOURCE_FIELD_BLANK[f](a) && SOURCE_FIELD_BLANK[f](b))).length;

// ---- Families --------------------------------------------------------------

export function familyFieldBlank(field: FamilyMergeField, side: FamilyMergeSide): boolean {
  return field === 'type' ? !side.Type : !side.MarriageDate && side.MarriagePlaceId == null;
}

const partnersOf = (f: FamilyMergeSide): Partners => ({ partner1: f.Partner1Id, partner2: f.Partner2Id });

export type ChildRelation = Record<Slot, string>;

/** One child as the review lists it: its link in each family, read in the kept family's slots. */
export interface ChildRow {
  child: FamilyChildView;
  kept: ChildRelation | null;
  other: ChildRelation | null;
  /** In both families, linked differently: the reader picks one. */
  differs: boolean;
}

/** The kept family's partners after the merge (an empty place filled from the other). */
export function mergedPartners(preview: FamilyMergePreview, keep: Side): Partners {
  const kept = keep === 'a' ? preview.a : preview.b;
  const other = keep === 'a' ? preview.b : preview.a;
  return planSlots(partnersOf(kept), partnersOf(other)).result;
}

const birthYear = (c: FamilyChildView) => {
  const m = c.BirthDate?.match(/\d{4}/);
  return m ? Number(m[0]) : Number.POSITIVE_INFINITY;
};

/** Every child of either family, in birth order, with both links in the kept family's slots. */
export function childRows(preview: FamilyMergePreview, keep: Side): ChildRow[] {
  const kept = keep === 'a' ? preview.a : preview.b;
  const other = keep === 'a' ? preview.b : preview.a;
  const { map } = planSlots(partnersOf(kept), partnersOf(other));
  const rows = new Map<number, ChildRow>();
  for (const c of kept.children) rows.set(c.Id, { child: c, kept: { partner1: c.partner1, partner2: c.partner2 }, other: null, differs: false });
  for (const c of other.children) {
    const rel = mapRelationships({ partner1: c.partner1, partner2: c.partner2 }, map);
    const row = rows.get(c.Id);
    if (row) {
      row.other = rel;
      row.differs = row.kept!.partner1 !== rel.partner1 || row.kept!.partner2 !== rel.partner2;
    } else {
      rows.set(c.Id, { child: c, kept: null, other: rel, differs: false });
    }
  }
  return [...rows.values()].sort((x, y) => birthYear(x.child) - birthYear(y.child) || x.child.Id - y.child.Id);
}

/** The child links of the "Merge away" family that will move onto the kept one. */
export function movingChildren(rows: readonly ChildRow[]): number {
  return rows.filter((r) => r.kept == null).length;
}
