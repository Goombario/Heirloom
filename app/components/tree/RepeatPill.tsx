import React, { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { useReactFlow } from '@xyflow/react';
import { Users } from 'lucide-react';
import { READABLE_ZOOM } from '@/lib/tree/fitView';

/**
 * A repeat card (#13): a person reached again in one tree (pedigree collapse) is
 * drawn faded with a dashed outline, and this pill above it pans to their full
 * card. The repeat opens no editor of its own; a click anywhere on it goes to the
 * full card too.
 */
export function useJumpToCard(nodeId: string | undefined): () => void {
  const flow = useReactFlow();
  return useCallback(() => {
    if (!nodeId) return;
    const node = flow.getNode(nodeId);
    if (!node) return;
    const inner = flow.getInternalNode(nodeId);
    const x = (inner?.internals.positionAbsolute.x ?? node.position.x) + (node.measured?.width ?? 0) / 2;
    const y = (inner?.internals.positionAbsolute.y ?? node.position.y) + (node.measured?.height ?? 0) / 2;
    flow.setCenter(x, y, { zoom: Math.max(flow.getZoom(), READABLE_ZOOM), duration: 300 });
  }, [flow, nodeId]);
}

export function RepeatPill({ onJump }: { onJump: () => void }) {
  const t = useTranslations('treeView');
  return (
    <button
      type="button"
      className="tree-repeat-chip nodrag nopan focus-ring"
      title={t('repeat_title')}
      onClick={(e) => { e.stopPropagation(); onJump(); }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {t('repeat_pill')}
    </button>
  );
}

/**
 * The same person on another full card (#13): a woman who married brothers in
 * turn stands beside each. A small button (two people) on the card's top-right corner
 * pans to her other card. Selecting either card already outlines both.
 */
export function TwinBadge({ name, twin }: { name: string; twin: { nodeId: string; besideName?: string } }) {
  const t = useTranslations('treeView');
  const jump = useJumpToCard(twin.nodeId);
  const label = twin.besideName ? t('twin_beside', { name, partner: twin.besideName }) : t('twin_elsewhere', { name });
  return (
    <button
      type="button"
      className="tree-twin-badge nodrag nopan focus-ring"
      aria-label={label}
      title={label}
      onClick={(e) => { e.stopPropagation(); jump(); }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Users size={14} strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
}
