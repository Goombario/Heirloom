/**
 * The printed lists (#482): birthdays and anniversaries by month, for the people
 * who may still be living, and the tree's surnames with counts. Pure, no React.
 */
import { parseDateComponents, sortableYear } from '@/lib/date-utils';
import { mayBeLiving } from '@/lib/living';
import { compareText } from '@/lib/collation';

interface ListPerson {
  Id: number;
  FirstName: string | null;
  LastName: string | null;
  BirthDate: string | null;
  DeathDate: string | null;
  IsDeceased: number | null;
}

interface ListFamily {
  Id: number;
  Partner1Id: number | null;
  Partner2Id: number | null;
  MarriageDate: string | null;
  /** Set when the family ended by divorce, separation or annulment. */
  EndedDate?: string | null;
  EndedReason?: string | null;
}

/** One line in a month: a birthday or a couple's anniversary. */
interface CalendarRow {
  day: number;
  kind: 'birthday' | 'anniversary';
  /** The person, or the couple's two partners. */
  personIds: number[];
  /** The family, for an anniversary. */
  familyId?: number;
  /** The year it happened. */
  year: number;
}

export interface CalendarMonth {
  /** 1 to 12. */
  month: number;
  rows: CalendarRow[];
}

/** A plain day-of-the-year date, with no qualifier ("ABT", "BET"): only those have a day to remember. */
function dayOf(date: string | null | undefined): { year: number; month: number; day: number } | null {
  const c = parseDateComponents(date);
  return c && c.precision === 'full' ? { year: c.year, month: c.month!, day: c.day! } : null;
}

/**
 * Birthdays of the people who may still be living, and anniversaries of the couples
 * whose partners both may be, month by month in calendar order. Only whole dates
 * count; months with nothing in them are left out.
 */
export function birthdayCalendar(people: readonly ListPerson[], families: readonly ListFamily[], nowYear: number): CalendarMonth[] {
  const byId = new Map(people.map((p) => [p.Id, p]));
  const rows: (CalendarRow & { month: number })[] = [];
  for (const p of people) {
    const d = dayOf(p.BirthDate);
    if (d && mayBeLiving(p, nowYear)) rows.push({ month: d.month, day: d.day, kind: 'birthday', personIds: [p.Id], year: d.year });
  }
  for (const f of families) {
    const d = dayOf(f.MarriageDate);
    if (!d || f.EndedReason || f.EndedDate) continue;
    const partners = [f.Partner1Id, f.Partner2Id].map((id) => (id != null ? byId.get(id) : undefined));
    if (partners.some((p) => !p || !mayBeLiving(p, nowYear))) continue;
    rows.push({ month: d.month, day: d.day, kind: 'anniversary', personIds: partners.map((p) => p!.Id), familyId: f.Id, year: d.year });
  }
  const months: CalendarMonth[] = [];
  for (let month = 1; month <= 12; month++) {
    const inMonth = rows
      .filter((r) => r.month === month)
      .sort((a, b) => a.day - b.day || a.year - b.year)
      .map(({ month: _m, ...r }) => r);
    if (inMonth.length > 0) months.push({ month, rows: inMonth });
  }
  return months;
}

/** One surname and the people who carry it. */
export interface SurnameCount {
  /** As typed on the first person found with it; "" for people with no surname. */
  surname: string;
  count: number;
  /** The earliest and latest birth years among them, when any are known. */
  from: number | null;
  to: number | null;
}

/**
 * Every surname in the tree, A to Z in the reader's language, with how many people
 * carry it and the span of their birth years. Spellings that differ only in case
 * count together. People with no surname come last.
 */
export function surnameCounts(people: readonly ListPerson[]): SurnameCount[] {
  const map = new Map<string, SurnameCount>();
  for (const p of people) {
    const surname = (p.LastName ?? '').trim();
    const key = surname.toLocaleLowerCase();
    const row = map.get(key) ?? { surname, count: 0, from: null, to: null };
    row.count++;
    const year = sortableYear(p.BirthDate);
    if (year != null) {
      row.from = row.from == null ? year : Math.min(row.from, year);
      row.to = row.to == null ? year : Math.max(row.to, year);
    }
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => (a.surname === '' ? 1 : 0) - (b.surname === '' ? 1 : 0) || compareText(a.surname, b.surname));
}
