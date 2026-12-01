'use client';

import { useTranslations } from 'next-intl';
import type { FlowNodeData } from './types';

/**
 * Who married whom (#368, locked A + H1). A person with two or more partners gets
 * a ring numbered in marriage order where each spouse line leaves their card; the
 * partner card carries the same number where its line arrives, with a tip naming
 * the couple. Rings sit on the card's right edge (bottom edge on bars), at each
 * lane's offset, so they line up with the lanes SpouseEdge draws.
 */
export function MarriageRings({ data, bar = false }: { data: FlowNodeData; bar?: boolean }) {
  if (!data.marriageRings?.length) return null;
  return (
    <>
      {data.marriageRings.map((m) => (
        <span key={m.n} aria-hidden="true" className={`tree-marriage-mark tree-marriage-mark--ring${bar ? ' is-bar' : ''}`}
          style={{ ['--lane' as string]: `${m.lane}px`, ['--mark' as string]: m.color }}>
          {m.n}
        </span>
      ))}
    </>
  );
}

export function MarriageBadge({ data, name, bar = false }: { data: FlowNodeData; name: string; bar?: boolean }) {
  const t = useTranslations('treeView');
  const m = data.marriageBadge;
  if (!m) return null;
  const year = 'marriageYear' in data.person ? data.person.marriageYear : undefined;
  const tip = year !== undefined
    ? t('couple_tip_year', { a: m.ofName, b: name, year })
    : t('couple_tip', { a: m.ofName, b: name });
  return (
    <>
      <span className={`tree-marriage-mark tree-marriage-mark--badge${bar ? ' is-bar' : ''}`}
        style={{ ['--lane' as string]: `${m.lane}px`, ['--mark' as string]: m.color }}>
        <span aria-hidden="true">{m.n}</span>
        <span className="sr-only">{t('marriage_number', { n: m.n, name: m.ofName })}</span>
      </span>
      <span aria-hidden="true" className={`tree-couple-tip${bar ? ' is-bar' : ''}`}>{tip}</span>
    </>
  );
}
