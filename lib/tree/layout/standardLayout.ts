/**
 * Descendants / ancestors layout: one column-engine pass plus, in ancestors
 * mode, injection of the root person's siblings (they arrive as `siblings`
 * metadata on the root rather than as d3 children, because the d3 `children`
 * field holds PARENTS in ancestors mode).
 *
 * `orientation: 'horizontal'` runs the same engine with bar geometry, then
 * transposes the whole result to a left-to-right bar layout (see
 * transposeToHorizontal). Sibling injection happens in the pre-transpose
 * (vertical) frame so the transpose carries it along.
 */
import type { TreeNode, FlowNode, FlowEdge, LayoutOutput } from '@/app/components/tree/types';
import {
  layoutGeometry,
  type TreeSpacing,
  type TreeArrangement,
  type TreeOrientation,
  cardSize,
} from '@/lib/tree/geometry';
import { nodeKeyToId } from '@/lib/tree/keys';
import { computeColumnLayout, layoutBounds, toCompactCards, transposeToHorizontal } from './columnEngine';

export function computeStandardLayout(
  rootNode: TreeNode | null,
  mode: 'descendants' | 'ancestors' = 'descendants',
  orientation: TreeOrientation = 'vertical',
  /** Second name line on the vertical cards (picture and compact; bars ignore it). */
  secondName = false,
  /** The Display menu's Spacing (#249); Normal is today's gaps. */
  spacing: TreeSpacing = 'normal',
  /** The Display menu's Arrangement (#250); Compact is today's packing. */
  arrangement: TreeArrangement = 'compact',
): LayoutOutput {
  if (!rootNode) {
    return { nodes: [], edges: [], bounds: null, anchor: null };
  }

  const horizontal = orientation === 'horizontal';
  const compact = orientation === 'compact';
  const tall = !horizontal && secondName;
  const geometry = layoutGeometry({ horizontal, compact, secondName: tall, spacing });
  const dims = cardSize(orientation, tall);

  const { nodes, edges } = computeColumnLayout(rootNode, {
    orientation: mode === 'ancestors' ? 'up' : 'down',
    selectRoot: true,
    geometry,
    // Each of the start person's partners sits beside their own children (#249).
    rootRoom: mode === 'descendants',
    arrangement,
    cardDepth: horizontal ? dims.width : dims.height,
  });

  // Ancestor mode: place the root person's siblings at the same generation,
  // to the left of the root, with a dashed edge from the connecting parent.
  if (mode === 'ancestors' && rootNode.siblings && rootNode.siblings.length > 0) {
    const rootFlowNode = nodes.find((n) => n.id === nodeKeyToId({ personId: rootNode.id, role: 'person' }));
    if (rootFlowNode) {
      const rootLeft = rootFlowNode.position.x;
      const rootY = rootFlowNode.position.y;

      // Sort siblings by birth year so they render left-to-right in birth
      // order. Stable sort: unknown birthYear → end of list, ties keep DB order.
      const sortedSiblings = [...rootNode.siblings].sort((a, b) => {
        const aYear = a.birthYear ?? Number.POSITIVE_INFINITY;
        const bYear = b.birthYear ?? Number.POSITIVE_INFINITY;
        return aYear - bYear;
      });
      sortedSiblings.forEach((sibling, idx) => {
        const siblingX = rootLeft - (idx + 1) * (geometry.spreadExtent + geometry.minSiblingGap);
        const siblingNodeId = nodeKeyToId({ personId: sibling.id, role: 'sibling' });

        nodes.push({
          id: siblingNodeId,
          type: 'person',
          position: { x: siblingX, y: rootY },
          data: {
            person: {
              id: sibling.id,
              name: sibling.name,
              photoMediaId: sibling.photoMediaId,
              focalX: sibling.focalX,
              focalY: sibling.focalY,
              focalRadius: sibling.focalRadius,
              sex: sibling.sex,
              lifespan: sibling.lifespan,
              age: sibling.age,
              isDeceased: sibling.isDeceased,
              spouses: [],
            },
            isSpouse: false,
            isSelected: false,
          },
        } satisfies FlowNode);

        // Edge from the connecting parent node down to the sibling
        const parentNodeId = nodeKeyToId({ personId: sibling.connectingParentId, role: 'person' });
        if (nodes.some((n) => n.id === parentNodeId)) {
          edges.push({
            id: `sibling-edge-${sibling.connectingParentId}-${sibling.id}`,
            source: parentNodeId,
            target: siblingNodeId,
            type: 'smoothstep',
            style: { stroke: 'var(--color-tree-edge)', strokeWidth: 2 },
            sourceHandle: 'bottom',
            targetHandle: 'top-target',
          } satisfies FlowEdge);
        }
      });
    }
  }

  // Horizontal: transpose the finished vertical layout to a left-to-right bar
  // tree. Generations always run oldest to youngest from left to right, so the
  // root sits on the left in descendants and on the right in ancestors. Anchor
  // pins the root to that viewport edge so wide trees start reading from it.
  if (horizontal) {
    const t = transposeToHorizontal({ nodes, edges }, { mirror: false });
    return {
      nodes: t.nodes,
      edges: t.edges,
      bounds: layoutBounds(t.nodes, dims),
      anchor: {
        nodeId: nodeKeyToId({ personId: rootNode.id, role: 'person' }),
        placement: mode === 'ancestors' ? 'right' : 'left',
      },
    };
  }

  // Viewport anchor: the root person's card — pinned to the top edge in
  // descendants mode, the bottom edge in ancestors mode (Y is inverted there,
  // so the root person is on the bottom row).
  // Vertical compact (#379): the same layout, drawn with the compact cards.
  const out = compact ? toCompactCards({ nodes, edges }) : { nodes, edges };
  return {
    nodes: out.nodes,
    edges: out.edges,
    bounds: layoutBounds(nodes, dims),
    anchor: {
      nodeId: nodeKeyToId({ personId: rootNode.id, role: 'person' }),
      placement: mode === 'ancestors' ? 'bottom' : 'top',
    },
  };
}
