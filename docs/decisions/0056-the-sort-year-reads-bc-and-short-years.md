# 0056 — The sort year reads B.C. and short years as cards show them

**Date:** 2026-11-29 · **Context:** #315, #38 · **Status:** Proposed · **Area:** dates

[ADR 0016](0016-date-year-rule-and-death-only-cause.md) made one rule for the year a stored date
sorts by: `sortableYear()` in TypeScript and `"SortableYear"` in SQL, kept equal by a parity test.
That rule read the first 4-digit run, so `500 BC`, `ABT 44 BC`, `870` and `ABT 950` had no year and
sorted after every dated fact. #38 already taught cards to show those years (`plainDateYearLabel`).

## Decision

1. **The sort year is the year a card shows.** A plain date, or the part of a qualified date that
   0016 already picks (the stated year, a range's first bound, a bare `TO`'s end), is read the way
   `plainDateYearLabel` reads it: an era date (`500 BC`, `44 B.C.`, `9 AD`) or a whole ISO or GEDCOM
   date of one to four digits (`870`, `26 AUG 1819`, `13 JAN 1712/13` → 1712). Anything else falls
   back to the first 4-digit run, as before; a phrase is still null.
2. **B.C. is an astronomical year.** 1 B.C. is 0 and 500 B.C. is -499, the numbering
   `lib/date-intervals.ts` already uses for ages and checks, so subtraction across the era boundary
   stays right. Where a sort year is shown as text, `sortYearLabel` turns it back into `500 BC`.
3. **Still one rule in two languages.** `plainDateSortYear` (TypeScript) and `"PlainSortYear"`
   (SQL, `LANGUAGE sql` for PGlite) read the year; `"SortableYear"` picks the part in the same order
   as `splitDateQualifier`. A 1-3 digit year is only read from those whole-value patterns, so a day
   number is never taken for a year. Both languages trim the same whitespace (JavaScript's
   `trim()` set), and an all-zero `0000` is no year. Schema v78 replaces the functions; no table
   changes.
4. **Common shapes stay cheap.** `"SortableYear"` is one inlinable expression: a value shaped like
   `1850`, `26 AUG 1819`, `ABT 1850`, `BET 1850 AND …` or `FROM 1850 TO …` reads its first 4-digit
   run directly, and only the rest goes through the full parse (`"SortableYearFull"`). The parity
   test checks the two agree on every listed shape. On PGlite, 10,000 common dates take about as
   long as before v78 (about 100 ms); mixed rare shapes about 3x.

Everything else in 0016 stands.
