import React, { memo } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Handle, Position, type NodeProps } from 'reactflow';
import type { FlowNodeData } from './types';
import { BAR_CARD_HEIGHT, BAR_CARD_WIDTH, PARENT_STUB_LENGTH, PARENT_STUB_WIDTH, PERSON_CARD_WIDTH, personCardHeight } from '@/lib/tree/geometry';

/**
 * An empty slot in the Even ancestors chart (#250): an unknown parent of a known
 * person. A faint dashed box of the card's size, joined to its child by a dotted
 * line (#306). For editors it is a button that adds that parent (#305), named
 * "Add a father for Ivy Holm"; for viewers it stays decoration, hidden from
 * screen readers (the person's own card already says who is known). The handles
 * match the cards' target set so the line can arrive from below (vertical) or
 * either side (horizontal bars).
 */
const PedigreeGapNode: React.FC<NodeProps<FlowNodeData>> = ({ type, data }) => {
  const t = useTranslations('treeView');
  const bar = type === 'pedigreeGapBar';
  const style = {
    width: bar ? BAR_CARD_WIDTH : PERSON_CARD_WIDTH,
    height: bar ? BAR_CARD_HEIGHT : personCardHeight(!!data.secondNameOn),
  };
  const handles = (
    <>
      <Handle type="target" position={Position.Top} id="top-target" isConnectable={false} style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Bottom} id="bottom-target" isConnectable={false} style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Left} id="left" isConnectable={false} style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Right} id="right-target" isConnectable={false} style={{ opacity: 0 }} />
    </>
  );
  const gap = data.gapOf;
  const onAdd = data.onAddParent;
  if (gap && onAdd) {
    const label = t('add_parent_for', { side: gap.slot === 0 ? 'father' : 'mother', name: gap.childName || t('this_person') });
    return (
      <div style={style}>
        <button
          type="button"
          className="tree-pedigree-gap tree-pedigree-gap--add nodrag nopan focus-ring"
          style={style}
          aria-label={label}
          title={label}
          onClick={(e) => { e.stopPropagation(); onAdd(gap, e.currentTarget); }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Plus className="tree-pedigree-gap__plus" aria-hidden="true" />
        </button>
        {handles}
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="tree-pedigree-gap" style={style}>
      {handles}
    </div>
  );
};

export default memo(PedigreeGapNode);

/**
 * A missing parent in the Compact ancestors chart (#307): a short dashed stub
 * from the card toward where the parent would be, ending in a small ring; the
 * father's a quarter of the way along the card, the mother's three quarters.
 * For editors the ring is a button that grows into a round + on hover or focus
 * (always on touch screens) and adds that parent, like an Even slot (#305). For
 * viewers it is decoration, hidden from screen readers.
 */
const ParentStubNodeInner: React.FC<NodeProps<FlowNodeData>> = ({ type, data }) => {
    const t = useTranslations('treeView');
    const bar = type === 'parentStubBar';
    const style = bar
        ? { width: PARENT_STUB_LENGTH, height: PARENT_STUB_WIDTH }
        : { width: PARENT_STUB_WIDTH, height: PARENT_STUB_LENGTH };
    const cls = `tree-parent-stub${bar ? ' tree-parent-stub--bar' : ''}`;
    const gap = data.gapOf;
    const onAdd = data.onAddParent;
    if (!gap || !onAdd) {
        return (
            <div aria-hidden="true" className={cls} style={style}>
                <span className="tree-parent-stub__line" />
                <span className="tree-parent-stub__mark" />
            </div>
        );
    }
    const label = t('add_parent_for', { side: gap.slot === 0 ? 'father' : 'mother', name: gap.childName || t('this_person') });
    return (
        <div className={cls} style={style}>
            <span aria-hidden="true" className="tree-parent-stub__line" />
            <button
                type="button"
                className="tree-parent-stub__mark tree-parent-stub__mark--add nodrag nopan focus-ring"
                aria-label={label}
                onClick={(e) => { e.stopPropagation(); onAdd(gap, e.currentTarget); }}
                onDoubleClick={(e) => e.stopPropagation()}
            >
                <Plus className="tree-parent-stub__plus" aria-hidden="true" />
                <span aria-hidden="true" className="tree-parent-stub__tip">{label}</span>
            </button>
        </div>
    );
};

export const ParentStubNode = memo(ParentStubNodeInner);
