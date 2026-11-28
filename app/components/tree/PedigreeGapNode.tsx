import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import type { FlowNodeData } from './types';
import { BAR_CARD_HEIGHT, BAR_CARD_WIDTH, PERSON_CARD_WIDTH, personCardHeight } from '@/lib/tree/geometry';

/**
 * An empty slot in the Even ancestors chart (#250): an unknown parent of a known
 * person. A faint dashed box of the card's size, joined to its child by a dotted
 * line (#306), and hidden from screen readers (the person's own card already
 * says who is known). The handles match the cards' target set so the line can
 * arrive from below (vertical) or either side (horizontal bars).
 */
const PedigreeGapNode: React.FC<NodeProps<FlowNodeData>> = ({ type, data }) => {
  const bar = type === 'pedigreeGapBar';
  return (
    <div
      aria-hidden="true"
      className="tree-pedigree-gap"
      style={{
        width: bar ? BAR_CARD_WIDTH : PERSON_CARD_WIDTH,
        height: bar ? BAR_CARD_HEIGHT : personCardHeight(!!data.secondNameOn),
      }}
    >
      <Handle type="target" position={Position.Top} id="top-target" isConnectable={false} style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Bottom} id="bottom-target" isConnectable={false} style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Left} id="left" isConnectable={false} style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Right} id="right-target" isConnectable={false} style={{ opacity: 0 }} />
    </div>
  );
};

export default memo(PedigreeGapNode);
