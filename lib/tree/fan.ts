/**
 * The fan chart (#376): the ancestors tree drawn as rings around one person. Pure
 * geometry, no React. Angles are in degrees, SVG style (0 = right, 90 = down), and
 * the fan's centre is (0, 0).
 *
 * Slots are numbered the Ahnentafel way: 1 is the person in the middle, the
 * parents of slot n are 2n and 2n + 1. Generation g holds slots 2^g … 2^(g+1) − 1,
 * left to right. A person's two parents fill their slots in the same order as the
 * Even pedigree chart (`parentSlots`), so left and right match the Ancestors tree.
 */
import type { TreeNode } from '@/app/components/tree/types';
import { BRANCH_COLORS } from './geometry';

export type FanShape = 'half' | 'full';
/** Family lines and Plain are looks; the rest are research views (#394, `fan-views.ts`). */
export type FanColour = 'lines' | 'plain' | 'country' | 'sourcing' | 'photos' | 'notes' | 'research';

export const FAN_SHAPES = ['half', 'full'] as const satisfies readonly FanShape[];
export const FAN_COLOURS = ['lines', 'plain', 'country', 'sourcing', 'photos', 'notes', 'research'] as const satisfies readonly FanColour[];
/** The Display list's two groups (#394 V1). */
export const FAN_LOOK_COLOURS = ['lines', 'plain'] as const satisfies readonly FanColour[];
export const FAN_RESEARCH_COLOURS = ['country', 'sourcing', 'photos', 'notes', 'research'] as const satisfies readonly FanColour[];
export const FAN_MIN_GENERATIONS = 3;
export const FAN_MAX_GENERATIONS = 7;
/** Generations shown when nothing is stored: the root plus four rings on desktop. */
export const FAN_DEFAULT_GENERATIONS = 5;
/** And on a phone, where the half circle is only a screen wide. */
export const FAN_DEFAULT_GENERATIONS_PHONE = 4;

/** The middle circle's radius (room for a photo and a two-line name), then each ring's width, outward. */
const RING_WIDTHS = [84, 74, 78, 96, 96, 70, 60];
/** The "half" fan's sweep: a half circle unless Display's Angle widens it, past the horizontal
 *  on each side, in steps of FAN_HALF_SWEEP_STEP. */
export const FAN_HALF_SWEEP = 180;
export const FAN_HALF_SWEEP_MAX = 270;
export const FAN_HALF_SWEEP_STEP = 5;

/** The four grandparents' lines (#376 K1): the tree's branch colours plus a fourth. */
const FAN_LINE_COLOURS = [BRANCH_COLORS[0], BRANCH_COLORS[1], BRANCH_COLORS[2], '#38bdf8'];
/** How strongly a line's colour tints a segment, by generation (lighter outward). */
const LINE_TINT = [0, 0, 0.42, 0.32, 0.24, 0.18, 0.14];

/** How a segment's words sit (#376 G1), from the room it has. */
export type FanLabelMode = 'along' | 'outward' | 'given' | 'none';

export interface FanSlot {
  /** Ahnentafel number. */
  n: number;
  generation: number;
  /** Start and end angle, and inner and outer radius. */
  a0: number;
  a1: number;
  r0: number;
  r1: number;
  /** The person here, or null for an empty slot (an unknown parent). */
  person: TreeNode | null;
  /** For an empty slot: whose parent it stands for, and which one (0 first, 1 second). */
  childId?: number;
  childName?: string;
  slot?: 0 | 1;
  /** 0–3: the grandparent line this slot belongs to, from generation 2 out. */
  line: number | null;
  /** The person below's link to this parent, when it isn't by birth. */
  link?: TreeNode['parentLink'];
  label: FanLabelMode;
  /** Words along the ring read anticlockwise here, so they aren't upside down (`alongFlipped`). */
  flip: boolean;
}

export interface FanLayout {
  slots: FanSlot[];
  /** The outer radius of the last ring drawn. */
  radius: number;
  /** The centre disc's radius: always a whole circle, in either shape. */
  core: number;
  shape: FanShape;
  start: number;
  sweep: number;
}

const isFemale = (n: TreeNode) => n.sex === 'F';

/**
 * A person's two parents in slot order, or nulls. With two or more parent families
 * the fan shows one: the first with no non-birth link (the birth family), else the
 * first listed. Within it, the record's order, except that a woman listed before a
 * man goes second, as in the Even pedigree; a lone parent takes the second slot only
 * when she is a woman. The fan never sets anyone's sex from a slot.
 */
export function fanParents(node: TreeNode): [TreeNode | null, TreeNode | null] {
  let parents = node.children ?? [];
  if (parents.some((p) => p.parentFamily != null)) {
    const families = [...new Set(parents.map((p) => p.parentFamily ?? 0))].sort((a, b) => a - b);
    const birth = families.find((f) => parents.every((p) => (p.parentFamily ?? 0) !== f || !p.parentLink));
    const chosen = birth ?? families[0];
    parents = parents.filter((p) => (p.parentFamily ?? 0) === chosen);
  }
  if (parents.length === 0) return [null, null];
  if (parents.length === 1) return isFemale(parents[0]) ? [null, parents[0]] : [parents[0], null];
  const [a, b] = parents;
  return isFemale(a) && !isFemale(b) ? [b, a] : [a, b];
}

/** The fan's angles: the half fan over the top, centred on straight up (180° to 270°
 *  by `halfSweep`), or a full circle with the first parent's side on the left. */
export function fanSweep(shape: FanShape, halfSweep = FAN_HALF_SWEEP): { start: number; sweep: number } {
  if (shape === 'full') return { start: 90, sweep: 360 };
  const sweep = Math.max(FAN_HALF_SWEEP, Math.min(FAN_HALF_SWEEP_MAX, halfSweep));
  return { start: 270 - sweep / 2, sweep };
}

/** Each ring's inner radius, outward from the middle disc; [g] is generation g's inner edge. */
export function ringRadii(generations: number): number[] {
  const radii = [0];
  for (let g = 0; g < generations; g++) radii.push(radii[g] + RING_WIDTHS[Math.min(g, RING_WIDTHS.length - 1)]);
  return radii;
}

/** Room a segment has for words: its arc length at mid-radius and its depth. */
export function labelMode(arc: number, depth: number): FanLabelMode {
  if (arc > 70 && depth < 120) return 'along';
  if (arc >= 26 && depth >= 80) return 'outward';
  if (arc >= 13) return 'given';
  return 'none';
}

/** The grandparent line (0–3) of slot n, or null in the two inner generations. */
export function lineOf(n: number): number | null {
  const g = Math.floor(Math.log2(n));
  return g < 2 ? null : (n >> (g - 2)) - 4;
}

/** A segment's tint for the Family lines colouring, or null for plain. */
export function lineTint(slot: Pick<FanSlot, 'line' | 'generation'>): { colour: string; opacity: number } | null {
  if (slot.line == null) return null;
  return { colour: FAN_LINE_COLOURS[slot.line], opacity: LINE_TINT[Math.min(slot.generation, LINE_TINT.length - 1)] };
}

/**
 * Lay the fan out from the ancestors tree. `generations` counts the middle person,
 * so 5 is the person and four rings. With `gaps`, a known person's unknown parent is
 * an empty slot one ring out (never behind a repeat, whose parents are drawn elsewhere).
 */
export function layoutFan(root: TreeNode, opts: { generations: number; shape: FanShape; gaps: boolean; halfSweep?: number }): FanLayout {
  const generations = Math.max(1, Math.min(FAN_MAX_GENERATIONS, Math.round(opts.generations)));
  const { start, sweep } = fanSweep(opts.shape, opts.halfSweep);
  const radii = ringRadii(generations);
  const slots: FanSlot[] = [];
  const place = (person: TreeNode | null, n: number, extra: Partial<FanSlot> = {}) => {
    const g = Math.floor(Math.log2(n));
    const width = sweep / 2 ** g;
    const i = n - 2 ** g;
    const a0 = start + i * width;
    const r0 = radii[g];
    const r1 = radii[g + 1];
    const arc = g === 0 ? Infinity : (Math.PI / 180) * width * ((r0 + r1) / 2);
    slots.push({
      n, generation: g, a0, a1: a0 + width, r0, r1, person, line: lineOf(n),
      label: g === 0 ? 'along' : labelMode(arc, r1 - r0), flip: alongFlipped(a0 + width / 2, opts.shape), ...extra,
    });
  };
  const walk = (node: TreeNode, n: number) => {
    place(node, n, node.parentLink ? { link: node.parentLink } : {});
    const g = Math.floor(Math.log2(n));
    if (g + 1 >= generations) return;
    fanParents(node).forEach((parent, j) => {
      const pn = 2 * n + j;
      if (parent) walk(parent, pn);
      else if (opts.gaps && !node.repeat) place(null, pn, { childId: node.id, childName: node.name, slot: j as 0 | 1 });
    });
  };
  walk(root, 1);
  return { slots, radius: radii[generations], core: radii[1], shape: opts.shape, start, sweep };
}

/** A point at radius r and angle a (degrees). */
function polar(r: number, a: number): [number, number] {
  const t = (a * Math.PI) / 180;
  return [r * Math.cos(t), r * Math.sin(t)];
}

const f = (v: number) => Math.round(v * 10) / 10;

/** The SVG path of a ring segment (or of the middle disc when r0 is 0). */
export function segmentPath(r0: number, r1: number, a0: number, a1: number): string {
  if (a1 - a0 >= 360) {
    // A whole disc or ring: two half arcs each way.
    const outer = `M${f(r1)},0 A${f(r1)},${f(r1)} 0 1 1 ${f(-r1)},0 A${f(r1)},${f(r1)} 0 1 1 ${f(r1)},0 Z`;
    return r0 <= 0 ? outer : `${outer} M${f(r0)},0 A${f(r0)},${f(r0)} 0 1 0 ${f(-r0)},0 A${f(r0)},${f(r0)} 0 1 0 ${f(r0)},0 Z`;
  }
  const large = a1 - a0 > 180 ? 1 : 0;
  const [x0, y0] = polar(r1, a0);
  const [x1, y1] = polar(r1, a1);
  if (r0 <= 0) return `M0,0 L${f(x0)},${f(y0)} A${f(r1)},${f(r1)} 0 ${large} 1 ${f(x1)},${f(y1)} Z`;
  const [x2, y2] = polar(r0, a1);
  const [x3, y3] = polar(r0, a0);
  return `M${f(x0)},${f(y0)} A${f(r1)},${f(r1)} 0 ${large} 1 ${f(x1)},${f(y1)} L${f(x2)},${f(y2)} A${f(r0)},${f(r0)} 0 ${large} 0 ${f(x3)},${f(y3)} Z`;
}

/**
 * Where a segment's words go: the mid point, and the rotation that keeps them the
 * right way up. Along the ring for wide segments, reading outward for thin ones.
 */
export function labelPlacement(slot: Pick<FanSlot, 'a0' | 'a1' | 'r0' | 'r1' | 'label' | 'flip'>): { x: number; y: number; rotate: number } {
  const am = (slot.a0 + slot.a1) / 2;
  const [x, y] = polar((slot.r0 + slot.r1) / 2, am);
  const norm = ((am % 360) + 360) % 360;
  const rotate = slot.label === 'along'
    ? (slot.flip ? am - 90 : am + 90)
    : (norm > 270 || norm < 90 ? am : am + 180);
  return { x, y, rotate: ((rotate % 360) + 360) % 360 };
}

/**
 * Along the ring, the full circle's lower half reads the other way (anticlockwise)
 * so it isn't upside down; the turn is at the horizontal, the same for every ring.
 * The half fan never turns: its overhang below the horizontal reads on from the
 * segments above it.
 */
function alongFlipped(am: number, shape: FanShape): boolean {
  const norm = ((am % 360) + 360) % 360;
  return shape === 'full' && norm > 0 && norm < 180;
}

/** Generations whose along-the-ring words bend with the arc instead of sitting straight. */
export const FAN_CURVED_GENERATIONS = 4;

/**
 * The arc a curved label line sits on: the segment's whole span, drawn in the
 * direction the words read. `offset` is the line's distance in px from the middle
 * of the stack, positive for later lines: inward on the upper half (the first line
 * is outermost, as with straight words) and outward on the lower half.
 */
export function labelArc(slot: Pick<FanSlot, 'a0' | 'a1' | 'r0' | 'r1' | 'flip'>, offset: number): string {
  const flipped = slot.flip;
  // Reading order runs outward-in on the upper half and inward-out on the lower.
  const r = (slot.r0 + slot.r1) / 2 + (flipped ? offset : -offset);
  const [from, to] = flipped ? [slot.a1, slot.a0] : [slot.a0, slot.a1];
  const [x0, y0] = polar(r, from);
  const [x1, y1] = polar(r, to);
  const large = slot.a1 - slot.a0 > 180 ? 1 : 0;
  return `M${f(x0)},${f(y0)} A${f(r)},${f(r)} 0 ${large} ${flipped ? 0 : 1} ${f(x1)},${f(y1)}`;
}

/** The room, in px, a label's line has: along the arc, or across the ring. */
export function labelRoom(slot: Pick<FanSlot, 'a0' | 'a1' | 'r0' | 'r1' | 'label'>): number {
  if (slot.label === 'along') return (Math.PI / 180) * (slot.a1 - slot.a0) * ((slot.r0 + slot.r1) / 2) * 0.86;
  return slot.r1 - slot.r0 - 10;
}

/** Cut text to about `room` px at `size` px type, with an ellipsis. */
export function fitText(text: string, room: number, size: number): string {
  const max = Math.floor(room / (size * 0.56));
  if (text.length <= max) return text;
  if (max <= 1) return '';
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** The fan's bounding box in its own coordinates, with `pad` around it. */
export function fanBounds(layout: Pick<FanLayout, 'radius' | 'core' | 'shape' | 'sweep'>, pad = 24): { x: number; y: number; width: number; height: number } {
  const r = layout.radius + pad;
  // Below the centre: the overhang's outer corners, or the centre circle if lower.
  const overhang = Math.max(0, (layout.sweep - 180) / 2);
  const below = Math.ceil(Math.max(layout.core, layout.radius * Math.sin((overhang * Math.PI) / 180)));
  return layout.shape === 'full'
    ? { x: -r, y: -r, width: 2 * r, height: 2 * r }
    : { x: -r, y: -r, width: 2 * r, height: r + below + pad };
}

/** The generation whose given-name-only segments add the last name on a second line. */
export const FAN_SURNAME_GENERATION = 5;

/** The generation whose along-the-ring names may take three lines (its segments are narrow but deep). */
export const FAN_THREE_LINE_GENERATION = 4;

/**
 * A name broken at spaces into at most `count` lines, keeping the longest line as
 * short as it can be. Fewer lines when there are fewer words.
 */
export function splitName(name: string, count: number): string[] {
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length <= 1 || count <= 1) return [words.join(' ')];
  let best: string[] = [];
  let bestMax = Infinity;
  const go = (from: number, left: number, acc: string[]) => {
    if (left === 1) {
      const lines = [...acc, words.slice(from).join(' ')];
      const max = Math.max(...lines.map((l) => l.length));
      if (max < bestMax) { best = lines; bestMax = max; }
      return;
    }
    for (let to = from + 1; to <= words.length - left + 1; to++) go(to, left - 1, [...acc, words.slice(from, to).join(' ')]);
  };
  go(0, Math.min(count, words.length), []);
  return best;
}

/**
 * The centre person's name on two lines, evenly split (each line cut to fit); a
 * single word stays on one.
 */
export function centreNameLines(name: string, room: number, size: number): string[] {
  return splitName(name, 2).map((line) => fitText(line, room, size));
}
