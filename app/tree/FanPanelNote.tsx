'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { SourcingMeter } from '@/app/components/ui/SourcingMeter';
import type { FanPersonFacts } from '@/lib/data/types';
import { FAN_RESEARCH_COLOURS, type FanColour } from '@/lib/tree/fan';
import { ruleNameArgs, type FanCheckSummary } from '@/lib/tree/fan-views';

/**
 * The person panel's line for the fan's research view (#394): the same value the
 * segment's colour stands for, with links to the data check or the case for
 * Research helps. Nothing for Family lines and Plain, or before the lookup arrives.
 */
export function FanPanelNote({ personId, colour, facts, checks }: {
  personId: number;
  colour: FanColour;
  facts: Map<number, FanPersonFacts> | null;
  checks: Map<number, FanCheckSummary> | null;
}) {
  const t = useTranslations('treeView');
  const tChecks = useTranslations('dataChecks');
  if (!(FAN_RESEARCH_COLOURS as readonly string[]).includes(colour)) return null;
  const f = facts?.get(personId);
  if (!f) return null;
  const label = <div className="eyebrow mb-1">{t(`fan_colour_${colour as 'country'}`)}</div>;
  let body: React.ReactNode;
  switch (colour) {
    case 'country':
      body = <div className="text-sm">{f.country ? t('fan_tip_born_in', { place: f.birthPlace ?? f.country }) : t('fan_tip_no_country')}</div>;
      break;
    case 'sourcing':
      body = f.totalFacts > 0
        ? <SourcingMeter sourced={f.sourcedFacts} total={f.totalFacts} label={t('fan_tip_sourced', { sourced: f.sourcedFacts, total: f.totalFacts })} />
        : <div className="text-sm text-text-muted">{t('fan_panel_no_facts')}</div>;
      break;
    case 'photos':
      body = <div className="text-sm">{t('fan_tip_photos', { count: f.photos })}</div>;
      break;
    case 'notes':
      body = <div className="text-sm">{t('fan_tip_notes', { count: f.notes })}</div>;
      break;
    default: {
      const c = checks?.get(personId);
      const items: React.ReactNode[] = [];
      for (const e of c?.entries ?? []) {
        items.push(
          <li key={e.id}>
            {t(e.kind === 'impossible' ? 'fan_panel_problem' : 'fan_panel_look')}{' '}
            <Link className="text-link underline" href={`/data-checks?entry=${encodeURIComponent(e.id)}`}>{tChecks(`rule_${e.rule}` as 'rule_death_before_birth', ruleNameArgs(e))}</Link>
          </li>,
        );
      }
      for (const k of f.openCases) {
        items.push(
          <li key={`case-${k.id}`}>
            {t('fan_panel_case')}{' '}
            <Link className="text-link underline" href={`/cases/view?id=${k.id}`}>{k.title}</Link>
          </li>,
        );
      }
      if (f.noParents) items.push(<li key="parents">{t('fan_key_research_parents')}</li>);
      body = items.length
        ? <ul className="grid gap-1 text-sm">{items}</ul>
        : <div className="text-sm text-text-muted">{t('fan_key_research_none')}</div>;
    }
  }
  return <div>{label}{body}</div>;
}
