/**
 * SQL for `"SortableYear"(<expr>)` that answers ISO dates (`1850`, `1850-03`,
 * `1850-03-11`) without calling the function (#436).
 *
 * Import stores GEDCOM day dates as ISO, so most stored dates have this shape,
 * and the function's own fast path does not cover it: each one fell through to
 * the full parse in `"SortableYearFull"`, about 65 µs a call on Postgres. On a
 * 10,000-person tree that made the home page, the families list and the tree
 * seconds slower. The CASE here reads the year straight off the first four
 * characters and hands every other shape to the function, so the result is the
 * same on every value (__tests__/unit/sortable-year-sql-parity.pglite.test.ts).
 *
 * It lives at the call sites, not in the function, because redefining the
 * function is a schema change, which a patch release can't carry (ADR 0057).
 *
 * `expr` is evaluated up to three times, so pass a column reference, not a
 * subquery.
 */
export function sortableYearSql(expr: string): string {
    return `(CASE WHEN ${expr} ~ '^[1-9][0-9]{3}(-[0-9]{2}){0,2}$' THEN left(${expr}, 4)::int ELSE "SortableYear"(${expr}) END)`;
}
