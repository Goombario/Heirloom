/**
 * Which of a spouse's children count as the person's stepchildren (#366, ADR 0058).
 *
 * A stepchild is any child of a spouse who isn't the person's own, whether or not
 * a Step link is recorded, except one plainly born after the marriage was over:
 *
 * - born before or during the marriage: counts;
 * - born after a recorded divorce or annulment of the marriage: doesn't;
 * - born after the spouse's later marriage began (a marriage of theirs that began
 *   after this one did): doesn't;
 * - a birth, divorce or marriage date that can't be read, or doesn't settle it
 *   (an approximate date overlapping the end): counts.
 *
 * A recorded Step link always wins; callers check it before this guard. The tree
 * service and the Relationship tool share this rule so the two never disagree.
 *
 * Pure: no DB, no DOM. Dates are compared as intervals (`lib/date-intervals.ts`),
 * so "after" means every reading of the birth falls after every reading of the end.
 */
import { dateInterval, definitelyBefore } from '@/lib/date-intervals';

/** One marriage of the spouse, as the guard needs it. */
export interface GuardMarriage {
  /** The family's id. */
  id: number;
  marriageDate: string | null | undefined;
  /** The earliest recorded divorce or annulment date, if any. */
  endDate?: string | null;
}

/** True when `later` is plainly after `earlier` (both readable, no overlap). */
function plainlyAfter(later: string | null | undefined, earlier: string | null | undefined): boolean {
  const a = dateInterval(later);
  const b = dateInterval(earlier);
  return !!a && !!b && definitelyBefore(b, a);
}

/**
 * Whether a child born `birthDate` counts as a stepchild through `marriage` (the
 * person's marriage to the child's parent). `spouseMarriages` is every marriage of
 * that parent, including this one.
 */
export function countsAsStepChild(
  birthDate: string | null | undefined,
  marriage: GuardMarriage,
  spouseMarriages: readonly GuardMarriage[],
): boolean {
  if (plainlyAfter(birthDate, marriage.endDate)) return false;
  for (const other of spouseMarriages) {
    if (other.id === marriage.id) continue;
    // The spouse's later marriage: one that plainly began after this one.
    if (!plainlyAfter(other.marriageDate, marriage.marriageDate)) continue;
    if (plainlyAfter(birthDate, other.marriageDate)) return false;
  }
  return true;
}
