import React from 'react';
import { useTranslations } from 'next-intl';

/**
 * The stacked-card hint (#349): a partner who had another marriage that isn't
 * drawn on this chart shows two card edges peeking out behind their card, up and
 * to the right. It adds no text and no width. It is a real button: activating it
 * re-roots the tree on that partner, where every marriage is drawn.
 *
 * Render it before the card, inside the node, so the card paints over it and
 * only the two edges show.
 */
export function OtherMarriagesStack({ name, step, onOpen }: { name: string; step: number; onOpen: () => void }) {
  const t = useTranslations('treeView');
  return (
    <button
      type="button"
      className="tree-card-stack nodrag nopan focus-ring"
      style={{ '--stack-step': `${step}px` } as React.CSSProperties}
      aria-label={t('other_marriages', { name })}
      title={t('other_marriages', { name })}
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <span aria-hidden="true" className="tree-card-stack__edge tree-card-stack__edge--far" />
      <span aria-hidden="true" className="tree-card-stack__edge" />
    </button>
  );
}
