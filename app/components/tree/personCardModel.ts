/**
 * Shared derivation for the tree's person cards (portrait `PersonNode`, bar
 * `PersonBarNode` and Vertical compact `PersonCompactNode`, #379). The cards must
 * interpret a person identically —
 * name abbreviation, initials, living status and the shown age — so that logic
 * lives here once instead of drifting between two components.
 */

import type { LivingStatus } from '@/lib/living';

/** A name token wrapped in quotes is the integrated nickname (e.g. "Ned"). */
function isNicknameToken(w: string): boolean {
  return /^["“].*["”]$/.test(w);
}

/**
 * Abbreviate middle names to initials when the name is long. The name already
 * reflects the person's primary name (resolved server-side from name variants),
 * with any preferred nickname integrated in quotes.
 *   "Osric Lionel Fairweather" → "Osric L. Fairweather"
 *   "Edmund \"Ned\" Ashby David Thornbury" → "\"Ned\" A. D. Thornbury"
 */
function getDisplayName(fullName: string): string {
  const name = fullName.trim();
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length <= 2 || name.length <= 15) return name;

  const last = words[words.length - 1];
  const middle = words.slice(1, -1);
  const nick = middle.find(isNicknameToken);

  // Long name with a nickname → drop the original first name, lead with the
  // nickname, keep middle names as initials (they distinguish people).
  if (nick) {
    const restInitials = middle.filter(w => !isNicknameToken(w)).map(w => w.charAt(0).toUpperCase() + '.');
    return [nick, ...restInitials, last].join(' ');
  }

  const first = words[0];
  const midInitials = middle.map(w => w.charAt(0).toUpperCase() + '.');
  return [first, ...midInitials, last].join(' ');
}

export interface PersonCardInput {
  name: string;
  isDeceased?: boolean | null;
  /** Computed server-side; a string such as "6mo" for infants. */
  age?: number | string;
}

export interface PersonCardModel {
  /** Abbreviated primary name for display. */
  displayName: string;
  /** One- or two-letter initials for the avatar fallback. */
  initials: string;
  /** The status the card's mark shows (#736). */
  status: LivingStatus;
  /** The age the card shows when ages are on, or null when it shows none. */
  age: string | null;
}

/**
 * Font size for a name when the canvas is zoomed out, shrunk so the longest
 * unbreakable word still fits `maxWidth`. Shared by PersonNode (portrait) and
 * PersonBarNode (bar), which pass their own width/max-size.
 */
export function getZoomedOutFontSize(displayName: string, maxWidth: number, maxFontSize: number): number {
  const charWidthRatio = 0.45; // approx char width as a fraction of font size (proportional sans)
  const longestSegment = displayName.split(/\s+/).reduce((a, b) => (a.length >= b.length ? a : b), '');
  const fittingSize = maxWidth / (longestSegment.length * charWidthRatio);
  return Math.floor(Math.min(maxFontSize, Math.max(10, fittingSize)));
}

/** Measures `text`'s width in px at `fontSize`, in the card's own font. */
export type NameMeasure = (text: string, fontSize: number) => number;

/** The compact card's name (#379): its size and the text to set, which carries
 *  soft hyphens where a too-long word may break. */
export interface FittedName {
  fontSize: number;
  text: string;
}

const COMPACT_NAME_SIZE = 13;
const COMPACT_NAME_MIN_SIZE = 11;
/** A word that doesn't fit even at the minimum is set here and hyphenated. */
const COMPACT_NAME_HYPHEN_SIZE = 12;
/** Never break a word before its fourth letter. */
const MIN_HYPHEN_PREFIX = 3;
/** The card has room for three lines of name above the dates; two is the aim. */
const COMPACT_NAME_MAX_LINES = 3;
const SOFT_HYPHEN = '\u00AD';

/** A name's unbreakable runs: words, split after a hard hyphen ("Marchbanks-",
 *  "Ellery") and at soft hyphens, each with what joins it to the run before. */
function nameRuns(text: string): { run: string; join: ' ' | '' | 'soft' }[] {
  const runs: { run: string; join: ' ' | '' | 'soft' }[] = [];
  text.split(/\s+/).filter(Boolean).forEach((word, w) => {
    word.split(SOFT_HYPHEN).forEach((piece, p) => {
      piece.split(/(?<=-)(?=.)/).forEach((run, r) => {
        runs.push({ run, join: r > 0 ? '' : p > 0 ? 'soft' : w > 0 ? ' ' : '' });
      });
    });
  });
  return runs;
}

/** How many lines `text` takes at `size` in `width`, wrapped as the browser
 *  wraps it: at spaces, after hard hyphens and at soft hyphens (which then
 *  draw a hyphen at the line's end). */
function nameLines(text: string, width: number, size: number, measure: NameMeasure): number {
  let lines = 1;
  let line = '';
  for (const { run, join } of nameRuns(text)) {
    if (!line) { line = run; continue; }
    const joined = line + (join === ' ' ? ' ' : '') + run;
    if (measure(joined, size) <= width) { line = joined; continue; }
    lines++;
    line = run;
  }
  return lines;
}

/** The widest unbreakable run, a soft-hyphen piece measured with its hyphen. */
function widestRun(text: string, size: number, measure: NameMeasure): number {
  const runs = nameRuns(text);
  return Math.max(0, ...runs.map((r, i) => measure(runs[i + 1]?.join === 'soft' ? `${r.run}-` : r.run, size)));
}

/** Insert soft hyphens into every word too long for `width` at `size`, each
 *  piece as long as fits with its hyphen. */
function hyphenate(text: string, width: number, size: number, measure: NameMeasure): string {
  // A hard hyphen is already a break, so each run between them is fitted alone.
  return text.split(/\s+/).filter(Boolean).map((word) => word.split(/(?<=-)(?=.)/).map((run) => {
    let rest = run;
    const parts: string[] = [];
    while (measure(rest, size) > width) {
      let i = rest.length - 1;
      while (i > MIN_HYPHEN_PREFIX && measure(`${rest.slice(0, i)}-`, size) > width) i--;
      if (i <= MIN_HYPHEN_PREFIX || i >= rest.length) break;
      parts.push(rest.slice(0, i));
      rest = rest.slice(i);
    }
    return [...parts, rest].join(SOFT_HYPHEN);
  }).join('')).join(' ');
}

/**
 * Fit a name to the Vertical compact card's text column (#379). At 13px the name
 * is set as is when every word fits the line and it takes two lines at most.
 * Otherwise it shrinks just enough, in quarter pixels down to 11px, for its
 * longest word to fit and the name to take two lines (a third when even 11px
 * can't make two). A word that doesn't fit at 11px is set at 12px with a soft
 * hyphen where it fits ("Featherstone-" / "haugh"), so the browser breaks it with
 * a visible hyphen and never mid-word without one. `measure` is the card's own
 * font; the card clamps the name at three lines.
 */
export function fitCompactName(name: string, width: number, measure: NameMeasure): FittedName {
  const fits = (size: number, lines: number) =>
    widestRun(name, size, measure) <= width && nameLines(name, width, size, measure) <= lines;
  for (const lines of [2, COMPACT_NAME_MAX_LINES]) {
    for (let size = COMPACT_NAME_SIZE; size >= COMPACT_NAME_MIN_SIZE; size -= 0.25) {
      if (fits(size, lines)) return { fontSize: size, text: name };
    }
  }
  if (widestRun(name, COMPACT_NAME_MIN_SIZE, measure) <= width) {
    // Every word fits at 11px but the name runs past three lines: set it at 11.
    return { fontSize: COMPACT_NAME_MIN_SIZE, text: name };
  }
  return { fontSize: COMPACT_NAME_HYPHEN_SIZE, text: hyphenate(name, width, COMPACT_NAME_HYPHEN_SIZE, measure) };
}

/** The zoomed-out compact card's name: as large as fits, up to 16px, in three lines. */
const ZOOMED_NAME_MAX_SIZE = 16;
const ZOOMED_NAME_MIN_SIZE = 10;

/**
 * Fit a name to the compact card zoomed out (#379), where the dates drop away and
 * the name grows to stay legible: the largest size, in half pixels from 16px down
 * to 10px, at which every word fits and the name takes three lines at most. A word
 * too long even at 10px breaks at a soft hyphen, as on the card at full size.
 */
export function fitZoomedOutCompactName(name: string, width: number, measure: NameMeasure): FittedName {
  for (let size = ZOOMED_NAME_MAX_SIZE; size >= ZOOMED_NAME_MIN_SIZE; size -= 0.5) {
    if (widestRun(name, size, measure) <= width && nameLines(name, width, size, measure) <= COMPACT_NAME_MAX_LINES) {
      return { fontSize: size, text: name };
    }
  }
  for (let size = ZOOMED_NAME_MAX_SIZE; size >= ZOOMED_NAME_MIN_SIZE; size -= 0.5) {
    const text = hyphenate(name, width, size, measure);
    if (nameLines(text, width, size, measure) <= COMPACT_NAME_MAX_LINES) return { fontSize: size, text };
  }
  return { fontSize: ZOOMED_NAME_MIN_SIZE, text: hyphenate(name, width, ZOOMED_NAME_MIN_SIZE, measure) };
}

export function personCardModel(person: PersonCardInput): PersonCardModel {
  const displayName = getDisplayName(person.name || 'Unknown');

  // Strip surrounding quotes so a nickname-led name yields a letter initial (P, not ").
  const nameWords = displayName.split(/\s+/).map(w => w.replace(/^["“]+|["”]+$/g, '')).filter(Boolean);
  const initials = nameWords.length >= 2
    ? (nameWords[0].charAt(0) + nameWords[nameWords.length - 1].charAt(0)).toUpperCase()
    : (nameWords[0]?.charAt(0) ?? '?').toUpperCase();

  const status: LivingStatus = person.isDeceased === true ? 'deceased'
    : person.isDeceased === false ? 'living'
    : 'unknown';

  // No age for an unknown status at 70+: it would read as the age of someone who
  // may well have died, so only the mark shows.
  const age = person.age === undefined
    || (status === 'unknown' && typeof person.age === 'number' && person.age >= 70)
    ? null
    : String(person.age);

  return {
    displayName,
    initials,
    status,
    age,
  };
}

/**
 * A `lang` hint for a second name written in Chinese or Japanese script, so the
 * browser picks a CJK face with the right glyph forms at the small size. Other
 * scripts inherit the page language.
 */
export function secondNameLang(name: string): string | undefined {
  if (/[\u3040-\u30ff]/.test(name)) return 'ja';
  if (/[\u3400-\u9fff\uf900-\ufaff]/.test(name)) return 'zh';
  if (/[\uac00-\ud7af]/.test(name)) return 'ko';
  return undefined;
}
