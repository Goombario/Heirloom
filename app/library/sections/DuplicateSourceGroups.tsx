'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/app/components/ui';
import type { SourceWithCitationCount } from '@/lib/db/queries/sources';
import type { SourceDuplicateGroup } from '@/lib/library/source-duplicates';
import SourcesTable from './SourcesTable';

/**
 * The Sources tab's "Likely duplicates" view (#489, board S1): what the check looks
 * for, then each group of likely copies with why they match and Merge….
 */
export default function DuplicateSourceGroups({ groups, sources, treeId, canMerge, onOpen, onMerge, empty }: {
  groups: SourceDuplicateGroup[];
  /** The sources the other filters leave, every group member among them. */
  sources: SourceWithCitationCount[];
  treeId: number | null;
  canMerge: boolean;
  onOpen: (id: number) => void;
  onMerge: (source: SourceWithCitationCount, otherId: number) => void;
  empty: React.ReactNode;
}) {
  const t = useTranslations('recordMerge');
  const byId = new Map(sources.map((s) => [s.Id, s]));
  const shown = groups
    .map((g) => ({ ...g, rows: g.ids.map((id) => byId.get(id)).filter((s): s is SourceWithCitationCount => !!s) }))
    .filter((g) => g.rows.length > 1);

  const why = (g: (typeof shown)[number]) => {
    const first = g.rows[0];
    if (g.reason === 'title') return first.Title?.trim() ?? '';
    const year = first.Title?.match(/\b\d{4}\b/)?.[0];
    return [first.Author?.trim(), year].filter(Boolean).join(', ');
  };

  return (
    <>
      <p className="m-0 mt-1 mb-4 text-sm text-text-secondary">{t('duplicates_tip')}</p>
      {shown.length === 0 ? empty : (
        <div className="grid gap-4">
          {shown.map((g) => (
            <div key={g.ids.join('-')} className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-border bg-card-alt px-5 py-3">
                <p className="m-0 min-w-0 text-base text-text">
                  <span className="font-medium">{t(`reason_${g.reason}`)}</span>
                  {why(g) && <span className="text-text-secondary"> · {why(g)}</span>}
                </p>
                {canMerge && (
                  <Button variant="primary" size="sm" onClick={() => onMerge(g.rows[0], g.rows[1].Id)}>{t('merge_ellipsis')}</Button>
                )}
              </div>
              <SourcesTable sources={g.rows} treeId={treeId} onOpen={onOpen} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
