'use client';

import { useTranslations } from 'next-intl';
import type { FlowNodeData } from './types';

/**
 * The mark's outline in colourblind mode: the same shape, in the same order, as
 * the BranchEdge markers on that marriage's children's lines (square, circle,
 * triangle, diamond), so the number and the lines below it agree without colour.
 */
function MarkShape({ n }: { n: number }) {
  const common = { fill: 'var(--color-card)', stroke: 'var(--mark)', strokeWidth: 2, strokeLinejoin: 'round' as const };
  switch ((n - 1) % 4) {
    case 0: return <rect x={1} y={1} width={18} height={18} rx={1.5} {...common} />;
    case 1: return <circle cx={10} cy={10} r={9} {...common} />;
    case 2: return <polygon points="10,0.8 19.4,18.6 0.6,18.6" {...common} />;
    default: return <polygon points="10,0.6 19.4,10 10,19.4 0.6,10" {...common} />;
  }
}

/** One numbered mark: a ring, or the lane's branch shape in colourblind mode. */
function Mark({ m, kind, bar, shape, dim = false }: { m: { n: number; color: string; lane: number; gap?: number }; kind: 'ring' | 'badge'; bar: boolean; shape: boolean; dim?: boolean }) {
  const shapeCls = shape ? ` is-shape is-shape-${(m.n - 1) % 4}` : '';
  const gap = m.gap !== undefined ? { ['--gap' as string]: `${m.gap}px` } : {};
  return (
    <span aria-hidden="true" className={`tree-marriage-mark tree-marriage-mark--${kind}${bar ? ' is-bar' : ''}${m.gap !== undefined ? ' is-between' : ''}${dim ? ' is-dim' : ''}${shapeCls}`}
      style={{ ['--lane' as string]: `${m.lane}px`, ['--mark' as string]: m.color, ...gap }}>
      {shape && <svg className="tree-marriage-mark__shape" viewBox="0 0 20 20"><MarkShape n={m.n} /></svg>}
      <span className="tree-marriage-mark__n">{m.n}</span>
    </span>
  );
}

/**
 * Who married whom (#368, locked A + H1). A person with two or more partners gets
 * a ring numbered in marriage order where each spouse line leaves their card; the
 * partner card carries the same number where its line arrives (the partner beside
 * them gets one mark, centred in the gap between the two cards). Rings sit on the
 * card's right edge (bottom edge on bars), at each lane's offset, so they line up
 * with the lanes SpouseEdge draws. In colourblind mode each takes its lane's
 * branch shape instead of a circle.
 */
export function MarriageRings({ data, bar = false }: { data: FlowNodeData; bar?: boolean }) {
  if (!data.marriageRings?.length) return null;
  return (
    <>
      {data.marriageRings.map((m) => (
        <Mark key={m.n} m={m} kind="ring" bar={bar} shape={!!data.colorblindMode} dim={data.activeMark !== undefined ? m.n !== data.activeMark : !!(data.mutePartners && m.childless)} />
      ))}
    </>
  );
}

/**
 * A partner card: the marriage's number where its line arrives (two or more
 * partners only), and, on a partner card whose marriage has a date, a hover tip
 * with the year they married.
 */
export function MarriageBadge({ data, bar = false }: { data: FlowNodeData; bar?: boolean }) {
  const t = useTranslations('treeView');
  const m = data.marriageBadge;
  const ofName = data.isSpouse && !data.repeatOf ? m?.ofName ?? data.coupleOf : undefined;
  if (!m && !ofName) return null;
  const year = 'marriageYear' in data.person ? data.person.marriageYear : undefined;
  // Only a known marriage date is worth a hover tip; the cards already name the couple.
  const tip = ofName && year !== undefined ? t('married_tip', { year }) : null;
  return (
    <>
      {m && (
        <>
          <Mark m={m} kind="badge" bar={bar} shape={!!data.colorblindMode} />
          <span className="sr-only">{t('marriage_number', { n: m.n, name: m.ofName })}</span>
        </>
      )}
      {tip && <span aria-hidden="true" className={`tree-couple-tip${bar ? ' is-bar' : ''}`}>{tip}</span>}
    </>
  );
}
