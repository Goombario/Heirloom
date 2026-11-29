import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import type { FlowNodeData } from './types';
import { MARRIAGE_JOIN_SIZE } from '@/lib/tree/geometry';

// The handles all sit at the join's centre, so a child's line leaves the marriage
// line itself (a T), not the edge of an invisible box. 2px, not 0: React Flow
// reads a 0 handle size as the whole node's size.
const CENTRE_HANDLE: React.CSSProperties = {
    opacity: 0, top: 'calc(50% - 1px)', left: 'calc(50% - 1px)', right: 'auto', bottom: 'auto',
    width: 2, height: 2, minWidth: 0, minHeight: 0, border: 0, transform: 'none',
};

/**
 * A marriage join between separate partner cards (#304): an unmarked point on
 * the marriage line, in the gap before the partner's card. That marriage's
 * children's lines leave from it. Draws nothing; hidden from screen readers.
 */
const MarriageJoinNode: React.FC<NodeProps<FlowNodeData>> = () => (
    <div aria-hidden="true" style={{ width: MARRIAGE_JOIN_SIZE, height: MARRIAGE_JOIN_SIZE, position: 'relative' }}>
        <Handle type="source" position={Position.Bottom} id="bottom" style={CENTRE_HANDLE} />
        <Handle type="source" position={Position.Top} id="top" style={CENTRE_HANDLE} />
        <Handle type="source" position={Position.Right} id="right" style={CENTRE_HANDLE} />
        <Handle type="source" position={Position.Left} id="left-source" style={CENTRE_HANDLE} />
    </div>
);

export default memo(MarriageJoinNode);
