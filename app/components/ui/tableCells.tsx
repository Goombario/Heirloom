import Link from 'next/link';

/**
 * The one text style of the list tables' secondary cells (People, Families, Research
 * and Sources: places, types, counts, sourcing, "Living"): sans, regular, 13px,
 * secondary ink. The name or title column and the date columns keep their own.
 */
export const TABLE_CELL_TEXT = 'text-sm font-normal text-text-secondary';

/** An empty cell's muted dash, in the cell text's size. */
export function TableEmptyCell() {
  return <span className="text-sm font-normal text-text-muted">—</span>;
}

/** A place cell: the place's name as a link to its page, or "—" when none is set. */
export function TablePlaceCell({ name, placeId }: { name: string | null | undefined; placeId: number | null | undefined }) {
  if (!name) return <TableEmptyCell />;
  const cls = `inline-block align-middle max-w-[200px] truncate ${TABLE_CELL_TEXT}`;
  if (placeId == null) return <span className={cls}>{name}</span>;
  return (
    <Link href={`/places/view?id=${placeId}`} className={`${cls} no-underline hover:underline focus-ring rounded-sm`} title={name}>
      {name}
    </Link>
  );
}
