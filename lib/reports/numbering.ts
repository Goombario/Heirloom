/**
 * The numbering behind the printed ancestors and descendants reports (#482): pure,
 * no React. The ancestors report numbers by ahnentafel (the start person 1, a
 * person n's father 2n and mother 2n + 1); the descendants report is register
 * style with NGSQ numbering (every descendant a number in the order they are
 * listed, each couple's children in lower-case roman numerals, a "+" on those
 * carried on to a later generation).
 */
import type { Spouse, TreeNode } from '@/app/components/tree/types';
import { fanParents } from '@/lib/tree/fan';

/** One person in the ancestors report. */
export interface AhnenEntry {
  /** Ahnentafel number. */
  n: number;
  /** 1 for the start person, 2 for their parents… */
  generation: number;
  node: TreeNode;
  /** The person below's link to this parent when it isn't by birth. */
  link?: TreeNode['parentLink'];
  /** Already listed under this number: the line runs through them twice (pedigree collapse). */
  repeatOf?: number;
}

/** The ahnentafel number's generation, counting the start person as 1. */
export const ahnenGeneration = (n: number): number => Math.floor(Math.log2(n)) + 1;

/**
 * Everyone in the ancestors tree up to `generations` (counting the start person),
 * by ahnentafel number. A person reached twice is listed again as a pointer to
 * their first number, and their line isn't followed a second time.
 */
export function ahnentafel(root: TreeNode, generations: number): AhnenEntry[] {
  const out: AhnenEntry[] = [];
  const first = new Map<number, number>();
  const queue: { n: number; node: TreeNode; link?: TreeNode['parentLink'] }[] = [{ n: 1, node: root }];
  while (queue.length > 0) {
    const { n, node, link } = queue.shift()!;
    const generation = ahnenGeneration(n);
    const seen = first.get(node.id);
    const entry: AhnenEntry = { n, generation, node, ...(link ? { link } : {}) };
    if (seen != null) {
      out.push({ ...entry, repeatOf: seen });
      continue;
    }
    first.set(node.id, n);
    out.push(entry);
    if (node.repeat || generation >= generations) continue;
    const [father, mother] = fanParents(node);
    if (father) queue.push({ n: 2 * n, node: father, link: father.parentLink });
    if (mother) queue.push({ n: 2 * n + 1, node: mother, link: mother.parentLink });
  }
  return out.sort((a, b) => a.n - b.n);
}

/** One child in a couple's list in the descendants report. */
interface RegisterChild {
  /** The child's own NGSQ number. */
  n: number;
  /** "i", "ii"… within the couple. */
  roman: string;
  node: TreeNode;
  /** Carried on: they have their own entry in the next generation ("+"). */
  continued: boolean;
  /** The child's link to the person above when it isn't by birth (adoption). */
  link?: 'Adoption';
  /** Already listed under this number elsewhere in the report. */
  repeatOf?: number;
}

/** One of a descendant's partnerships, with its children. */
interface RegisterFamily {
  /** Null for children whose other parent isn't known. */
  spouse: Spouse | null;
  children: RegisterChild[];
}

/** One descendant's paragraph. */
export interface RegisterEntry {
  n: number;
  generation: number;
  node: TreeNode;
  /** Their line back to the start person, parent first ("Flint² (Aster¹)"). */
  line: TreeNode[];
  families: RegisterFamily[];
}

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

/** Lower-case roman numerals, as NGSQ lists a couple's children. */
export function roman(value: number): string {
  let rest = value;
  let out = '';
  for (const [v, s] of ROMAN) {
    while (rest >= v) { out += s; rest -= v; }
  }
  return out;
}

/** A descendant in the report: by birth or adoption. Step, foster and guardian links are left out. */
const isDescendant = (child: TreeNode) => !child.step && (child.childLink == null || child.childLink === 'Adoption');

/**
 * The descendants register: the start person, then generation by generation every
 * descendant with children of their own as a paragraph. Numbers follow NGSQ: each
 * child gets the next number as they are listed, so a carried-on child's paragraph
 * keeps the number their parent's list gave them.
 */
export function register(root: TreeNode, generations: number): RegisterEntry[] {
  const out: RegisterEntry[] = [];
  const numbered = new Map<number, number>([[root.id, 1]]);
  let next = 1;
  // Breadth first, so paragraphs come generation by generation in number order.
  const queue: { n: number; generation: number; node: TreeNode; line: TreeNode[] }[] = [{ n: 1, generation: 1, node: root, line: [] }];
  while (queue.length > 0) {
    const { n, generation, node, line } = queue.shift()!;
    const kids = (node.children ?? []).filter(isDescendant);
    // Each partner's children together, in the partners' order; then any child whose
    // other parent isn't a listed partner.
    const byBirth = [...kids].sort((a, b) => (a.birthYear ?? Infinity) - (b.birthYear ?? Infinity));
    const groups = node.spouses.map((spouse) => ({ spouse: spouse as Spouse | null, kids: byBirth.filter((c) => c.otherParentId === spouse.id) }));
    const lone = byBirth.filter((c) => !node.spouses.some((s) => s.id === c.otherParentId));
    if (lone.length > 0) groups.push({ spouse: null, kids: lone });
    // The last generation asked for is listed in its parents' paragraphs and gets no list of its own.
    const listed = generation < generations;
    const families: RegisterFamily[] = groups.map(({ spouse, kids: group }) => ({
      spouse,
      children: listed ? group.map((child, i) => {
        const seen = numbered.get(child.id);
        const own = seen ?? ++next;
        if (seen == null) numbered.set(child.id, own);
        const hasKids = !child.repeat && (child.children ?? []).some(isDescendant);
        const continued = seen == null && hasKids && generation + 1 < generations;
        if (continued) queue.push({ n: own, generation: generation + 1, node: child, line: [node, ...line] });
        return {
          n: own,
          roman: roman(i + 1),
          node: child,
          continued,
          ...(child.childLink === 'Adoption' ? { link: 'Adoption' as const } : {}),
          ...(seen != null ? { repeatOf: seen } : {}),
        };
      }) : [],
    }));
    out.push({ n, generation, node, line, families: families.filter((f) => f.spouse != null || f.children.length > 0) });
  }
  return out;
}
