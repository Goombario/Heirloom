import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { newEmptyClusterDb } from '../setup/pglite-snapshot';
import { query, __setTestDb } from '@/lib/db/connection.pglite';
import { sortableYear } from '@/lib/date-utils';
import { sortableYearSql } from '@/lib/db/queries/sortable-year';

vi.mock('@/lib/db/connection', async () => await import('@/lib/db/connection.pglite'));

/**
 * The specification of the year-extraction rule, in one list. `"SortableYear"`
 * in SQL and `sortableYear` in TypeScript must agree on every entry (#490,
 * ADR 0016). Adding a stored date shape to the app means adding a row here.
 */
const CASES: string[] = [
  '1850', '1850-03', '1850-03-15',
  'ABT 1850', 'EST 1850', 'CAL 1850', 'BEF 1920', 'AFT 1850', 'INT 1850',
  'BET 1850 AND 1855',
  'FROM 1850 TO 1880',
  'FROM 1850',
  'TO 1880',
  '(sometime in the 1850s)',
  '(abt 1850)',
  '()',
  'BET the fire AND 1855',
  'BET 1850',
  'ABT',
  'no digits at all',
  '',
  '   ',
  '26 AUG 1819',
  // #315: B.C., short years, and the date shapes around them.
  '500 BC', '44 B.C.', 'ABT 44 BC', '9 AD', '1 BC', '500 BCE', '500 bc',
  '870', 'ABT 950', 'BET 870 AND 880', 'FROM 44 BC TO 14 AD', 'TO 14 AD',
  '0870', '0', '0000', 'MAR 870', '5 MAR 870', '13 JAN 1712/13', 'BEF 1712/13',
  'INT 1850 (from a letter)', 'Spring 1850', '1850 AD', 'Spring 1850 AD',
  'abt 1850', 'from 1850 to 1880', 'FROM 1850 TO', 'BET 1850 AND',
  '12 1850', '5 5 1850', 'BC', '  500 BC  ',
  // #315 review: whitespace JavaScript's trim() strips, and the fast-path shapes.
  '\t870', '870\n', '870\r', '\tABT 870', '\u00a0870', '870 BC\u00a0', '\t(abt 1850)', '\t1850\t',
  '1850 AND 1860', 'ABT 1850 TO 1860', 'FROM 1850 AND 1860 BC', '1850 TO 500 BC', 'ABT 1850 BC',
  '26 aug 1819', 'BET 26 AUG 1819 AND 1820', 'FROM 1712/13 TO 1720', '00001850', '0000 BC',
];

describe('SortableYear: SQL mirrors TypeScript', () => {
  let mdb: PGlite;
  beforeAll(async () => {
    mdb = await newEmptyClusterDb();
    __setTestDb(mdb);
    await query('SELECT 1'); // triggers the lazy schema init gate
  });
  afterAll(async () => { __setTestDb(null); await mdb.close(); });

  it.each(CASES)('agrees on %j', async (value) => {
    const r = await query('SELECT "SortableYear"($1) AS y', [value]);
    const sql = (r.rows[0] as { y: number | null }).y;
    expect(sql, `SQL disagrees with sortableYear() for ${JSON.stringify(value)}`)
      .toBe(sortableYear(value));
  });

  it.each(CASES)('the fast path matches the full parse on %j', async (value) => {
    const r = await query('SELECT "SortableYear"($1) AS fast, "SortableYearFull"($1) AS full', [value]);
    const row = r.rows[0] as { fast: number | null; full: number | null };
    expect(row.fast).toBe(row.full);
  });

  // #436: the call-site ISO shortcut must give the function's answer on every
  // value, ISO or not, so swapping one for the other changes no result.
  const ISO_CASES = [
    '1850-03-11', '1850-03', '2024-12-31', '1000-01-01', '9999-99-99',
    '0870-03-11', '870-03-11', ' 1850-03-11', '1850-03-11 ', '1850-3-11', '1850-03-11-01', '1850/03/11',
  ];
  it.each([...CASES, ...ISO_CASES])('the ISO shortcut agrees with "SortableYear" on %j', async (value) => {
    const r = await query(`SELECT ${sortableYearSql('d')} AS fast, "SortableYear"(d) AS fn FROM (SELECT $1::text AS d) t`, [value]);
    const row = r.rows[0] as { fast: number | null; fn: number | null };
    expect(row.fast).toBe(row.fn);
  });

  it('the ISO shortcut returns null for a NULL date', async () => {
    const r = await query(`SELECT ${sortableYearSql('d')} AS y FROM (SELECT NULL::text AS d) t`);
    expect((r.rows[0] as { y: number | null }).y).toBeNull();
  });

  it('returns null for a NULL date', async () => {
    const r = await query('SELECT "SortableYear"(NULL) AS y');
    expect((r.rows[0] as { y: number | null }).y).toBeNull();
  });
});
