/**
 * The Display menu's faded step-family (#350). A partner's other marriages that
 * aren't drawn on the chart (`Spouse.otherFamilies`, from the tree service) are
 * folded into the tree before layout: each other spouse becomes an extra partner
 * card right after the partner it married (`stepOf`), and that marriage's
 * children become extra children (`step`) whose `otherParentId` is that spouse,
 * so their lines drop from the gap before it (#304 option A). One level deep:
 * the step-children's own families are not expanded.
 *
 * Pure: it returns a new tree and leaves the payload alone.
 */
import type { TreeNode, Spouse } from '@/app/components/tree/types';

export function withStepFamilies(node: TreeNode): TreeNode {
  let spouses: Spouse[] | undefined;
  let extraChildren: TreeNode[] = [];
  for (const sp of node.spouses ?? []) {
    if (!sp.otherFamilies?.length) continue;
    spouses ??= [];
    for (const fam of sp.otherFamilies) {
      extraChildren = extraChildren.concat(fam.children.map((c) => ({ ...c, otherParentId: fam.partner.id, step: true as const })));
    }
  }
  const children = node.children?.map(withStepFamilies);
  if (!spouses) return children === node.children ? node : { ...node, children };
  const out: Spouse[] = [];
  for (const sp of node.spouses) {
    if (!sp.otherFamilies?.length) { out.push(sp); continue; }
    // Its other marriages are drawn now, so no stacked-card hint (#349).
    const rest: Spouse = { ...sp };
    delete rest.otherFamilies;
    delete rest.otherMarriage;
    out.push(rest);
    for (const fam of sp.otherFamilies) out.push({ ...fam.partner, stepOf: sp.id, hasChildren: fam.children.length > 0 });
  }
  const all = [...(children ?? []), ...extraChildren];
  return { ...node, spouses: out, children: all.length > 0 ? all : undefined };
}

/**
 * Display › "Show step-children" off: drop the person's own stepchildren (a child
 * recorded as their stepchild, `TreeNode.step`, with everything below them) from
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
