/**
 * Same person, two full cards: a woman who married brothers in turn stands
 * beside each (#13). Each such card gets `data.twins`, the person's other full
 * cards, so it can show a link badge that pans there. A repeat card (it has its
 * own "Also in this tree" pill), a faded step card and an empty slot never count.
 *
 * Pure: it returns new nodes and leaves the input alone.
 */
import type { FlowNode, LayoutOutput, TreeNode } from '@/app/components/tree/types';
import { parseNodeId } from '@/lib/tree/keys';

/** The vertical cards: the picture card and the compact card (#379). */
const isPortrait = (n: FlowNode) => n.type === 'person' || n.type === 'personCompact';

function isFullCard(n: FlowNode): boolean {
  if (!isPortrait(n) || n.data.placeholder || n.data.repeatOf || n.data.stepLine) return false;
  const p = n.data.person as Partial<TreeNode> & { stepOf?: number };
  return p.stepOf === undefined && !p.step && !!n.data.person.id;
}

export function markTwinCards(out: LayoutOutput): LayoutOutput {
  const byPerson = new Map<number, FlowNode[]>();
  for (const n of out.nodes) {
    if (!isFullCard(n)) continue;
    const list = byPerson.get(n.data.person.id);
    if (list) list.push(n); else byPerson.set(n.data.person.id, [n]);
  }
  const nameOf = new Map<number, string>();
  for (const n of out.nodes) if (isPortrait(n) && n.data.person.id) nameOf.set(n.data.person.id, n.data.person.name);

  const twins = new Map<string, NonNullable<FlowNode['data']['twins']>>();
  for (const cards of byPerson.values()) {
    if (cards.length < 2) continue;
    for (const card of cards) {
      twins.set(card.id, cards.filter((c) => c !== card).map((c) => {
        const partner = parseNodeId(c.id)?.ofPartner;
        const besideName = partner !== undefined ? nameOf.get(partner) : undefined;
        return { nodeId: c.id, ...(besideName ? { besideName } : {}) };
      }));
    }
  }
  if (twins.size === 0) return out;
  return { ...out, nodes: out.nodes.map((n) => (twins.has(n.id) ? { ...n, data: { ...n.data, twins: twins.get(n.id) } } : n)) };
}
