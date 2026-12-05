/**
 * The pedigree chart (#410): the ancestors tree as boxes, the start person on the
 * left and each generation a column to the right. Pure geometry, no React.
 *
 * Every place is kept in the binary layout, known or not, so a box's height on the
 * page always says its generation, as on a paper pedigree. Slot order is the fan's
 * (`fanParents`): father above mother. Numbers are ahnentafel numbers, counted from
 * 1 on each chart; a printed continuation chart starts again at 1 with the person
 * its parent chart ran out at.
 */
import type { TreeNode } from '@/app/components/tree/types';
import { fanParents, fitText, splitName } from './fan';

export const PEDIGREE_MIN_GENERATIONS = 3;
export const PEDIGREE_MAX_GENERATIONS = 7;
/** Generations shown on screen when nothing is stored, counting the start person. */
export const PEDIGREE_DEFAULT_GENERATIONS = 4;
/** And on a phone, a screen wide. */
export const PEDIGREE_DEFAULT_GENERATIONS_PHONE = 3;
/** A printed page holds 4 generations, or 5 (#410 N1). */
export const PEDIGREE_PAGE_GENERATIONS = [4, 5] as const;
/** Printed charts stop here: a deep tree's continuation charts could run to hundreds. */
const PEDIGREE_MAX_SHEETS = 64;

/** What a box shows (#410 B1): dates and places, or years only. */
export type PedigreeBoxes = 'full' | 'years';
export const PEDIGREE_BOXES = ['full', 'years'] as const satisfies readonly PedigreeBoxes[];

/** Box sizes. A "full" box has the name and up to three b./m./d. lines; the outer
 *  column, and every box in Years only, has the name and one line. */
const PED_FULL_W = 212;
export const PED_FULL_H = 88;
const PED_COMPACT_W = 184;
const PED_COMPACT_H = 46;
/** A compact box with a non-birth link has a line for the word. */
export const PED_COMPACT_H_LINK = 58;
/** On a phone every box is compact and narrower, so three generations fit a screen. */
const PHONE_W = 128;
const PHONE_COL_GAP = 24;
/** One place in the outer column, box and gap. */
const ROW = 64;
/** Between columns, where the elbows run. */
const COL_GAP = 44;

export interface PedigreeBox {
  /** Ahnentafel number on this chart. */
  n: number;
  generation: number;
  /** Left and top. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The person here, or null for an empty place (an unknown parent). */
  person: TreeNode | null;
  /** For an empty place: whose parent it stands for, and which one (0 first, 1 second). */
  childId?: number;
  childName?: string;
  slot?: 0 | 1;
  /** The person on the left's link to this parent, when it isn't by birth. */
  link?: TreeNode['parentLink'];
  /** Name and one line, rather than the b./m./d. lines. */
  compact: boolean;
  /** In the outer column with a known parent further back: the line goes on. */
  more: boolean;
  /** The tallest the box may grow, centred on its place, for a name or line on two lines: its place's height less a gap. */
  room: number;
}

interface PedigreeEdge {
  d: string;
  /** To a non-birth parent, or to an empty place. */
  dashed: boolean;
}

export interface PedigreeLayout {
  boxes: PedigreeBox[];
  edges: PedigreeEdge[];
  bounds: { x: number; y: number; width: number; height: number };
}

/** The ahnentafel generation of number n (1 is generation 0). */
const generationOf = (n: number): number => Math.floor(Math.log2(n));

/** Whether a person has a parent on record past the chart's edge. */
const hasParents = (node: TreeNode) => !node.repeat && fanParents(node).some(Boolean);

/**
 * Lay the chart out. `generations` counts the start person. With `gaps`, a known
 * person's unknown parent is an empty place in the next column (never behind a
 * repeat, whose parents are drawn elsewhere).
 */
export function layoutPedigree(root: TreeNode, opts: { generations: number; boxes: PedigreeBoxes; gaps: boolean; phone?: boolean }): PedigreeLayout {
  const generations = Math.max(1, Math.min(PEDIGREE_MAX_GENERATIONS, Math.round(opts.generations)));
  const height = ROW * 2 ** (generations - 1);
  const colX: number[] = [0];
  const colGap = opts.phone ? PHONE_COL_GAP : COL_GAP;
  const widthOf = (g: number) => (opts.phone ? PHONE_W : opts.boxes === 'full' && g < generations - 1 ? PED_FULL_W : PED_COMPACT_W);
  for (let g = 1; g < generations; g++) colX.push(colX[g - 1] + widthOf(g - 1) + colGap);

  const boxes: PedigreeBox[] = [];
  const edges: PedigreeEdge[] = [];
  const centreY = (n: number) => {
    const g = generationOf(n);
    return (height * (n - 2 ** g + 0.5)) / 2 ** g;
  };
  const place = (person: TreeNode | null, n: number, extra: Partial<PedigreeBox> = {}): PedigreeBox => {
    const g = generationOf(n);
    // An empty place is always the small box: it holds only the "add" mark.
    const compact = opts.phone || opts.boxes === 'years' || g === generations - 1 || person == null;
    const link = extra.link;
    const h = compact ? (link ? PED_COMPACT_H_LINK : PED_COMPACT_H) : PED_FULL_H;
    const box: PedigreeBox = {
      n, generation: g, x: colX[g], y: centreY(n) - h / 2, w: widthOf(g), h, person, compact,
      // The outer column's room keeps its boxes inside pedigreeFrame's half gap.
      room: Math.max(h, height / 2 ** g - (ROW - PED_COMPACT_H_LINK)),
      more: g === generations - 1 && person != null && hasParents(person), ...extra,
    };
    boxes.push(box);
    return box;
  };
  const elbow = (from: PedigreeBox, to: PedigreeBox) => {
    const y0 = from.y + from.h / 2;
    const y1 = to.y + to.h / 2;
    const mid = from.x + from.w + colGap / 2;
    edges.push({ d: `M${from.x + from.w} ${y0}H${mid}V${y1}H${to.x}`, dashed: to.person == null || to.link != null });
  };
  const walk = (node: TreeNode, n: number, extra: Partial<PedigreeBox> = {}) => {
    const box = place(node, n, extra);
    if (generationOf(n) + 1 >= generations) return;
    fanParents(node).forEach((parent, j) => {
      const pn = 2 * n + j;
      if (parent) {
        walk(parent, pn, parent.parentLink ? { link: parent.parentLink } : {});
        elbow(box, boxes.find((b) => b.n === pn)!);
      } else if (opts.gaps && !node.repeat) {
        elbow(box, place(null, pn, { childId: node.id, childName: node.name, slot: j as 0 | 1 }));
      }
    });
  };
  walk(root, 1);
  boxes.sort((a, b) => a.n - b.n);

  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { boxes, edges, bounds: { x: 0, y: top, width: right, height: bottom - top } };
}

/** Where a box's words sit: the first name line's baseline, the steps between lines, the gap to the first fact line. */
export const PED_NAME_TOP = 18;
export const PED_LINE_STEP = 14;
export const PED_FACT_GAP = 16;
/** Below the last line, and the link word's extra line. */
const PED_BOTTOM = 10;
const PED_LINK_LINE = 12;

/** A box's words fitted to it: each on one line or two, and the box grown, centred, to hold them. */
export interface PedigreeBoxFit {
  name: string[];
  /** Each fact line as drawn: one line, or two. */
  lines: string[][];
  y: number;
  h: number;
}

/** Text on one line if it fits, else two: a name split evenly at a space, a fact line filled from the left. */
function twoLines(text: string, room: number, size: number, even: boolean): string[] {
  if (fitText(text, room, size) === text) return [text];
  if (even) return splitName(text, 2).map((l) => fitText(l, room, size));
  const words = text.split(/\s+/).filter(Boolean);
  let first = 0;
  while (first < words.length - 1 && fitText(words.slice(0, first + 1).join(' '), room, size) === words.slice(0, first + 1).join(' ')) first++;
  if (first === 0) return [fitText(text, room, size)];
  return [words.slice(0, first).join(' '), fitText(words.slice(first).join(' '), room, size)];
}

/**
 * Fit a box's name and fact lines (#410): each goes on two lines when it doesn't
 * fit one, the name first, then the facts in order, as long as the box, grown
 * about its centre, stays within its `room`. What can't take a second line is cut
 * to fit as before. The box never shrinks below its laid-out height.
 */
export function fitPedigreeBox(
  box: Pick<PedigreeBox, 'y' | 'h' | 'room'>,
  words: { name: string; lines: string[]; link: string | null },
  sizes: { nameSize: number; nameRoom: number; lineSize: number; lineRoom: number },
): PedigreeBoxFit {
  const one = (text: string, room: number, size: number) => [fitText(text, room, size)];
  let name = one(words.name, sizes.nameRoom, sizes.nameSize);
  const lines = words.lines.map((l) => one(l, sizes.lineRoom, sizes.lineSize));
  const need = (n: string[], ls: string[][]) => {
    const factLines = ls.reduce((s, l) => s + l.length, 0);
    const last = PED_NAME_TOP + PED_LINE_STEP * (n.length - 1) + (factLines > 0 ? PED_FACT_GAP + PED_LINE_STEP * (factLines - 1) : 0);
    return Math.max(box.h, last + PED_BOTTOM + (words.link ? PED_LINK_LINE : 0));
  };
  const wrappedName = twoLines(words.name, sizes.nameRoom, sizes.nameSize, true);
  if (wrappedName.length > 1 && need(wrappedName, lines) <= box.room) name = wrappedName;
  words.lines.forEach((l, i) => {
    const wrapped = twoLines(l, sizes.lineRoom, sizes.lineSize, false);
    if (wrapped.length < 2) return;
    const next = lines.map((x, j) => (j === i ? wrapped : x));
    if (need(name, next) <= box.room) lines[i] = wrapped;
  });
  const h = need(name, lines);
  return { name, lines, y: box.y + box.h / 2 - h / 2, h };
}

/**
 * The most generations worth offering for a start person: as far back as anyone
 * is known on the pedigree's line (one parent family each, as drawn), plus one for
 * the empty places when they show. Kept within the chart's limits.
 */
export function pedigreeGenerationLimit(root: TreeNode, opts: { gaps: boolean }): number {
  const depth = (node: TreeNode): number => (node.repeat ? 1 : 1 + Math.max(0, ...fanParents(node).map((p) => (p ? depth(p) : 0))));
  const known = depth(root) + (opts.gaps ? 1 : 0);
  return Math.max(PEDIGREE_MIN_GENERATIONS, Math.min(PEDIGREE_MAX_GENERATIONS, known));
}

/** A whole chart's frame, every place filled: printed charts all use it, so each
 *  page draws its boxes the same size however few people it has. */
export function pedigreeFrame(generations: number, boxes: PedigreeBoxes): PedigreeLayout['bounds'] {
  const g = Math.max(1, Math.min(PEDIGREE_MAX_GENERATIONS, Math.round(generations)));
  const inner = (g - 1) * ((boxes === 'full' ? PED_FULL_W : PED_COMPACT_W) + COL_GAP);
  const height = ROW * 2 ** (g - 1);
  // The outer column's boxes sit half a gap inside the rows.
  const top = (ROW - PED_COMPACT_H_LINK) / 2;
  return { x: 0, y: top, width: inner + PED_COMPACT_W, height: height - 2 * top };
}

/** The person at each place in a chart's outer column whose line goes on, by number. */
export function outerAncestors(root: TreeNode, generations: number): { n: number; person: TreeNode }[] {
  const out: { n: number; person: TreeNode }[] = [];
  const walk = (node: TreeNode, n: number) => {
    if (generationOf(n) === generations - 1) {
      if (hasParents(node)) out.push({ n, person: node });
      return;
    }
    fanParents(node).forEach((parent, j) => { if (parent) walk(parent, 2 * n + j); });
  };
  walk(root, 1);
  return out;
}

export interface PedigreeSheet {
  /** The chart's start person. */
  root: TreeNode;
  /** Where this chart picks up: the chart (numbered from 1) and the number there. */
  from: { sheet: number; n: number } | null;
  /** The outer column's numbers that go on, and the chart each goes on in. */
  next: Map<number, number>;
}

/**
 * The printed charts (#410 N1): the first for the start person, then one for each
 * outer-column person whose line goes on, in the order they are reached (chart 1's
 * from top to bottom, then chart 2's, …). Stops at `max`; `truncated` says some
 * lines were left without a chart.
 */
export function pedigreeSheets(root: TreeNode, perPage: number, opts: { continuation: boolean; max?: number }): { sheets: PedigreeSheet[]; truncated: boolean } {
  const max = opts.max ?? PEDIGREE_MAX_SHEETS;
  const sheets: PedigreeSheet[] = [{ root, from: null, next: new Map() }];
  if (!opts.continuation) return { sheets, truncated: false };
  let truncated = false;
  for (let i = 0; i < sheets.length; i++) {
    for (const { n, person } of outerAncestors(sheets[i].root, perPage)) {
      if (sheets.length >= max) { truncated = true; break; }
      sheets.push({ root: person, from: { sheet: i + 1, n }, next: new Map() });
      sheets[i].next.set(n, sheets.length);
    }
  }
  return { sheets, truncated };
}
