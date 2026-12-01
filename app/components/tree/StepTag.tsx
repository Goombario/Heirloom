'use client';

import { useTranslations } from 'next-intl';

/**
 * The word "Step" on a step-child's card (#365 R1): the dashed outline and faded
 * photo say "not a birth child" only through line pattern and contrast, so the
 * card also says it in words, which also survives an exported image.
 * `bar` places it on the bar card's top edge instead of the photo's corner.
 */
export function StepTag({ bar = false }: { bar?: boolean }) {
  const t = useTranslations('treeView');
  return (
    <span className={`tree-step-tag${bar ? ' tree-step-tag--bar' : ''}`} title={t('step_tag_title')}>
      {t('step_tag')}
      <span className="sr-only">{`, ${t('step_tag_title')}`}</span>
    </span>
  );
}
