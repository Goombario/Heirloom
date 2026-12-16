'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FamilyMergeCandidate } from '@/lib/data/types';
import { getDataClient } from '@/lib/data';
import { formatYearOrEmpty } from '@/lib/date-utils';
import { Button, Card } from '@/app/components/ui';

/*
 * The family page's prompt (#489, board F1): when the same two partners have another
 * family together and neither family ends in a divorce, annulment or separation,
 * the rail offers to merge them. A family with a partner missing is never prompted;
 * it is offered only in the picker.
 */

/** The first family worth prompting a merge with, or null. `familyId` null turns it off. */
export function useFamilyMergePrompt(familyId: number | null, treeId: number | null, reloadKey: unknown): FamilyMergeCandidate | null {
  const [found, setFound] = useState<{ key: string; candidate: FamilyMergeCandidate | null } | null>(null);
  const key = `${familyId}:${treeId}`;
  useEffect(() => {
    if (familyId == null) return;
    let live = true;
    getDataClient()
      .then((client) => client.families.listMergeCandidates(familyId, treeId))
      .then((rows) => { if (live) setFound({ key, candidate: rows.find((c) => c.prompt) ?? null }); })
      .catch(() => { if (live) setFound({ key, candidate: null }); });
    return () => { live = false; };
  }, [familyId, treeId, key, reloadKey]);
  return familyId != null && found?.key === key ? found.candidate : null;
}

export function FamilyMergePromptCard({ candidate, partners, onMerge }: {
  candidate: FamilyMergeCandidate;
  partners: { FirstName: string | null; LastName: string | null }[];
  onMerge: () => void;
}) {
  const t = useTranslations('recordMerge');
  const names = partners.map((p) => p.FirstName?.trim() || p.LastName?.trim() || '').filter(Boolean);
  const year = formatYearOrEmpty(candidate.MarriageDate);
  const facts = [
    t('prompt_same_partners'),
    year ? t('prompt_married', { year }) : null,
    t('moves_children', { count: candidate.children }),
  ].filter(Boolean).join(', ');
  return (
    <Card pad={false} role="region" className="px-4 py-3.5" aria-labelledby="family-merge-prompt">
      <h3 id="family-merge-prompt" className="m-0 text-base font-medium text-text">{t('prompt_title', { a: names[0] ?? '', b: names[1] ?? '' })}</h3>
      <p className="m-0 mt-1 text-sm text-text-muted">{facts}. {t('prompt_why')}</p>
      <Button variant="outline" size="sm" className="mt-3" onClick={onMerge}>{t('prompt_action')}</Button>
    </Card>
  );
}
