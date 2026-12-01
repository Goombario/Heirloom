/**
 * The Display menu's "Show partners' other marriages" (#350, narrowed by #366 N1).
 * A partner's other marriages that aren't drawn on the chart (`Spouse.otherFamilies`,
 * from the tree service) are folded into the tree before layout: each other spouse
 * becomes an extra partner card right after the partner it married (`stepOf`).
 * The switch owns only that spouse and their dashed line; the children belong to
 * "Show step-children". When a step-child of that marriage is drawn (the switch is
 * on), their line moves to the other spouse (`otherParentId`), so they drop from
 * the gap before that card (#304 option A), as #350 first drew them.
 *
 * Pure: it returns a new tree and leaves the payload alone.
 */
import type { TreeNode, Spouse } from '@/app/components/tree/types';

export function withStepFamilies(node: TreeNode): TreeNode {
  const children = node.children?.map(withStepFamilies);
  if (!node.spouses?.some((sp) => sp.otherFamilies?.length)) return children === node.children ? node : { ...node, children };
  const out: Spouse[] = [];
  // Each other marriage's children, by id, to the other spouse they had them with.
  const moveTo = new Map<number, { from: number; to: number }>();
  for (const sp of node.spouses) {
    if (!sp.otherFamilies?.length) { out.push(sp); continue; }
    // Its other marriages are drawn now, so no stacked-card hint (#349).
    const rest: Spouse = { ...sp };
    delete rest.otherFamilies;
    delete rest.otherMarriage;
    out.push(rest);
    for (const fam of sp.otherFamilies) {
      out.push({ ...fam.partner, stepOf: sp.id, hasChildren: fam.children.length > 0 });
      for (const c of fam.children) if (!moveTo.has(c.id)) moveTo.set(c.id, { from: sp.id, to: fam.partner.id });
    }
  }
  const moved = children?.map((c) => {
    const m = c.step ? moveTo.get(c.id) : undefined;
    return m && c.otherParentId === m.from ? { ...c, otherParentId: m.to } : c;
  });
  return { ...node, spouses: out, children: moved };
}

/**
 * Display › "Show step-children" off: drop the person's own stepchildren (a child
 * recorded as their stepchild, or a spouse's child from another family who passes
 * the timing guard (#366), `TreeNode.step`, with everything below them) from
 * every generation. The partner they hang from (their birth parent) gets the
 * stacked-card hint (`otherMarriage`, #349) instead, since those children now
 * sit off the chart. Pure: it returns a new tree and leaves the payload alone.
 */
export function withoutStepChildren(node: TreeNode): TreeNode {
  if (!node.children) return node;
  const kept = node.children.filter((c) => !c.step).map(withoutStepChildren);
  const dropped = node.children.filter((c) => c.step);
  if (dropped.length === 0 && kept.every((c, i) => c === node.children![i])) return node;
  const birthParents = new Set(dropped.map((c) => c.otherParentId));
  const spouses = node.spouses?.map((sp) => (birthParents.has(sp.id) && !sp.otherMarriage ? { ...sp, otherMarriage: true as const } : sp));
  return { ...node, spouses, children: kept.length > 0 ? kept : undefined };
}
