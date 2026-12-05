/**
 * The hourglass chart (#409): the fan chart's ancestors above one person and their
 * descendants below, as cards. This module lays out the lower half only; the upper
 * half is `layoutFan` in a half circle. Pure geometry, no React. The centre person
 * sits at (0, 0), the middle of the fan's centre circle, so the cards start below it.
 *
 * Strictly direct descendants (owner, 2026-12-04): children by birth and adopted
 * children. A step-child, and a foster or guardian link, is left out, with
 * everything below it. An adopted child is kept and named in words, never by the
 * dashed line alone. The centre person's partners who share children get a pill
 * between the generations, in partner order (ADR 0058), each with its children
 * under it; descendants' own partners are left to the person panel.
 */
import type { Spouse, TreeNode } from '@/app/components/tree/types';
import { fitText, splitName } from './fan';

export const HOURGLASS_UP_MIN = 2;
export const HOURGLASS_UP_MAX = 7;
/** Generations up, counting the centre person, when nothing is stored (desktop and phone alike). */
export const HOURGLASS_UP_DEFAULT = 4;
export const HOURGLASS_DOWN_MIN = 1;
export const HOURGLASS_DOWN_MAX = 4;
export const HOURGLASS_DOWN_DEFAULT = 2;
export const HOURGLASS_DOWN_DEFAULT_PHONE = 1;

export const HG_CARD_W = 132;
export const HG_CARD_H = 46;
/** An adopted child's card has a third line for the word. */
export const HG_CARD_H_LINK = 58;
/** The card's name: its size, line pitch and the room across the card. */
export const HG_NAME_SIZE = 12;
export const HG_NAME_LH = 14;
const HG_NAME_ROOM = HG_CARD_W - 14;
export const HG_PILL_H = 26;
const SIBLING_GAP = 14;
const GROUP_GAP = 36;
/** From the centre circle's edge to the first row (pills, or cards when there are none). */
const FIRST_GAP = 22;
/** From a pill's foot to the cards under it. */
const PILL_TO_CARDS = 30;
/** One generation of cards to the next: room for the tallest card (adopted, two name lines). */
const ROW_PITCH = HG_CARD_H_LINK + HG_NAME_LH + 40;
/** The bus a family's drops leave from, this far above the cards. */
const BUS = 14;

export interface HourglassCard {
  person: TreeNode;
  /** Centre x and top y. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 1 for the centre person's children, 2 for grandchildren, and so on. */
  generation: number;
  /** Adopted by the person above: a dashed drop and the word on the card. */
  adopted: boolean;
  /** The name as drawn: one line when it fits, else two (each cut to fit); the card grows a line for the second. */
  nameLines: string[];
}

interface HourglassPill {
  partner: Spouse;
  /** Centre x and top y. */
  x: number;
  y: number;
  w: number;
}

interface HourglassEdge {
  d: string;
  dashed: boolean;
}

export interface HourglassLayout {
  cards: HourglassCard[];
  pills: HourglassPill[];
  edges: HourglassEdge[];
  /** The lower half's extent, or null when nothing is drawn below the centre. */
  bounds: { x: number; y: number; width: number; height: number } | null;
}

/** Whether a child belongs on the hourglass: by birth or adopted, not step, foster or guardian. */
export function isDirectChild(child: TreeNode): boolean {
  return !child.step && child.childLink !== 'Foster' && child.childLink !== 'Guardian';
}

/** A pill's width for its words: a rough measure, wide enough for the text the chart fits into it. */
export function pillWidth(text: string): number {
  return Math.min(240, Math.max(96, Math.round(text.length * 6.1) + 26));
}

/** A card's name: whole on one line when it fits, else split over two at a space. */
function hourglassNameLines(name: string): string[] {
  if (fitText(name, HG_NAME_ROOM, HG_NAME_SIZE) === name) return [name];
  return splitName(name, 2).map((line) => fitText(line, HG_NAME_ROOM, HG_NAME_SIZE));
}

const byBirth = (a: TreeNode, b: TreeNode) => (a.birthYear ?? Infinity) - (b.birthYear ?? Infinity);

/** A person's children on the chart, oldest first (unknown years last, record order kept). */
function keptChildren(node: TreeNode): TreeNode[] {
  if (node.repeat) return [];
  return (node.children ?? []).filter(isDirectChild).slice().sort(byBirth);
}

/**
 * The root's children in partner groups: one per partner they share, in the
 * partner order of `root.spouses`, then the children with no known other parent
 * (no pill). A child whose other parent isn't among the partners joins that last group.
 */
export function partnerGroups(root: TreeNode): { partner: Spouse | null; children: TreeNode[] }[] {
  const kids = keptChildren(root);
  const groups: { partner: Spouse | null; children: TreeNode[] }[] = [];
  const placed = new Set<TreeNode>();
  for (const sp of root.spouses ?? []) {
    const mine = kids.filter((k) => k.otherParentId === sp.id);
    if (mine.length === 0) continue;
    mine.forEach((k) => placed.add(k));
    groups.push({ partner: sp, children: mine });
  }
  const rest = kids.filter((k) => !placed.has(k));
  if (rest.length > 0) groups.push({ partner: null, children: rest });
  return groups;
}

/**
 * Lay out the descendants under the centre person. `generations` counts rows of
 * descendants (1 = children only). `core` is the fan's centre circle radius: the
 * first row starts below it. `pillText` gives a partner pill's words, for its width.
 */
export function layoutHourglass(
  root: TreeNode,
  opts: { generations: number; core: number; pillText: (partner: Spouse) => string },
): HourglassLayout {
  const down = Math.max(HOURGLASS_DOWN_MIN, Math.min(HOURGLASS_DOWN_MAX, Math.round(opts.generations)));
  const cards: HourglassCard[] = [];
  const pills: HourglassPill[] = [];
  const edges: HourglassEdge[] = [];
  const groups = partnerGroups(root);
  if (groups.length === 0) return { cards, pills, edges, bounds: null };

  const widthMemo = new Map<TreeNode, number>();
  const width = (node: TreeNode, gen: number): number => {
    const memo = widthMemo.get(node);
    if (memo != null) return memo;
    const kids = gen < down ? keptChildren(node) : [];
    const w = kids.length === 0
      ? HG_CARD_W
      : Math.max(HG_CARD_W, kids.reduce((sum, k) => sum + width(k, gen + 1), 0) + SIBLING_GAP * (kids.length - 1));
    widthMemo.set(node, w);
    return w;
  };
  const rowWidth = (kids: TreeNode[]) => kids.reduce((sum, k) => sum + width(k, 1), 0) + SIBLING_GAP * (kids.length - 1);

  const hasPills = groups.some((g) => g.partner);
  const pillY = opts.core + FIRST_GAP;
  const firstRow = hasPills ? pillY + HG_PILL_H + PILL_TO_CARDS : opts.core + FIRST_GAP + BUS;
  const rowY = (gen: number) => firstRow + (gen - 1) * ROW_PITCH;

  // Each group's width: its children's row, or its pill if wider.
  const texts = groups.map((g) => (g.partner ? opts.pillText(g.partner) : ''));
  const groupW = groups.map((g, i) => Math.max(rowWidth(g.children), g.partner ? pillWidth(texts[i]) : 0));
  const total = groupW.reduce((a, b) => a + b, 0) + GROUP_GAP * (groups.length - 1);

  // Place a person's card centred over its subtree, then its children below.
  const place = (node: TreeNode, gen: number, left: number) => {
    const w = width(node, gen);
    const x = left + w / 2;
    const adopted = node.childLink === 'Adoption';
    const nameLines = hourglassNameLines(node.name);
    const h = (adopted ? HG_CARD_H_LINK : HG_CARD_H) + (nameLines.length - 1) * HG_NAME_LH;
    const y = rowY(gen);
    cards.push({ person: node, x, y, w: HG_CARD_W, h, generation: gen, adopted, nameLines });
    const kids = gen < down ? keptChildren(node) : [];
    if (kids.length === 0) return x;
    let at = left + (w - (kids.reduce((s, k) => s + width(k, gen + 1), 0) + SIBLING_GAP * (kids.length - 1))) / 2;
    const xs: number[] = [];
    for (const k of kids) {
      xs.push(place(k, gen + 1, at));
      at += width(k, gen + 1) + SIBLING_GAP;
    }
    family(x, y + h, xs, kids, rowY(gen + 1));
    return x;
  };

  // A family's lines: down from the parent to a bus, across, and down to each child.
  // An adopted child's drop is dashed; the bus and the stem stay solid.
  const family = (fromX: number, fromY: number, xs: number[], kids: TreeNode[], childTop: number) => {
    const busY = childTop - BUS;
    const lo = Math.min(fromX, ...xs);
    const hi = Math.max(fromX, ...xs);
    edges.push({ d: `M${r(fromX)},${r(fromY)}V${r(busY)}${hi > lo ? `M${r(lo)},${r(busY)}H${r(hi)}` : ''}`, dashed: false });
    xs.forEach((cx, i) => edges.push({ d: `M${r(cx)},${r(busY)}V${r(childTop)}`, dashed: kids[i].childLink === 'Adoption' }));
  };

  // The root's row: groups side by side, centred under the centre person.
  let left = -total / 2;
  const anchors: number[] = [];
  groups.forEach((g, i) => {
    const gw = groupW[i];
    let at = left + (gw - rowWidth(g.children)) / 2;
    const xs: number[] = [];
    for (const k of g.children) {
      xs.push(place(k, 1, at));
      at += width(k, 1) + SIBLING_GAP;
    }
    const mid = left + gw / 2;
    if (g.partner) {
      const pw = pillWidth(texts[i]);
      pills.push({ partner: g.partner, x: mid, y: pillY, w: pw });
      family(mid, pillY + HG_PILL_H, xs, g.children, firstRow);
      anchors.push(mid);
    } else {
      // No pill: the children hang straight from the centre person's line.
      family(mid, hasPills ? pillY - BUS / 2 : opts.core, xs, g.children, firstRow);
      if (hasPills) anchors.push(mid);
    }
    left += gw + GROUP_GAP;
  });
  if (hasPills) {
    // The centre person's stem to the pills' bus, and down to each pill.
    const busY = pillY - BUS / 2;
    const lo = Math.min(0, ...anchors);
    const hi = Math.max(0, ...anchors);
    edges.push({ d: `M0,${r(opts.core)}V${r(busY)}${hi > lo ? `M${r(lo)},${r(busY)}H${r(hi)}` : ''}`, dashed: false });
    pills.forEach((p) => edges.push({ d: `M${r(p.x)},${r(busY)}V${r(p.y)}`, dashed: false }));
  }

  const xs = [...cards.map((c) => [c.x - c.w / 2, c.x + c.w / 2]), ...pills.map((p) => [p.x - p.w / 2, p.x + p.w / 2])].flat();
  const bottom = Math.max(...cards.map((c) => c.y + c.h));
  const x0 = Math.min(...xs);
  return { cards, pills, edges, bounds: { x: x0, y: opts.core, width: Math.max(...xs) - x0, height: bottom - opts.core } };
}

const r = (v: number) => Math.round(v * 10) / 10;
