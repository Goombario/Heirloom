/**
 * GEDCOM 7 read support (#419): rewrites a 7.x file's lines into the 5.5.1
 * shapes the parser already models, before it reads them.
 *
 * The parser is a 5.5.1 reader. A 7.0 file uses the same records with a few new
 * spellings, and without this pass some of it was lost silently: shared notes
 * (`SNOTE`), date phrases (`DATE … / PHRASE …`) and name translations
 * (`NAME / TRAN`). Rewriting at the line level keeps one parser and means the
 * passthrough the import keeps is already 5.5.1, so an export never re-emits a
 * 7.0-only tag such as an `SNOTE` pointer.
 *
 * Only a file whose header says `GEDC / VERS 7…` is touched. What has no 5.5.1
 * home is counted in `detailsDropped`, so the import report says so.
 */

interface Line {
    level: number;
    /** The level-0 record's own `@xref@`, if any. */
    xref: string | null;
    tag: string;
    value: string;
}

function parseLine(raw: string): Line | null {
    const m = /^\s*(\d+) +(?:(@[^@\s]+@) +)?(\S+)(?: (.*))?$/.exec(raw);
    if (!m) return null;
    return { level: Number(m[1]), xref: m[2] ?? null, tag: m[3], value: m[4] ?? '' };
}

function formatLine(l: Line): string {
    const head = l.xref ? `${l.level} ${l.xref} ${l.tag}` : `${l.level} ${l.tag}`;
    return l.value ? `${head} ${l.value}` : head;
}

/** True when the header declares GEDCOM 7 (`1 GEDC` / `2 VERS 7.0`). */
export function isGedcom7(lines: readonly string[]): boolean {
    let inHead = false;
    let inGedc = false;
    for (const raw of lines) {
        const l = parseLine(raw);
        if (!l) continue;
        if (l.level === 0) {
            if (inHead) return false; // the header has ended
            inHead = l.tag === 'HEAD';
            continue;
        }
        if (!inHead) continue;
        if (l.level === 1) inGedc = l.tag === 'GEDC';
        else if (l.level === 2 && inGedc && l.tag === 'VERS') return /^7(\.|$)/.test(l.value.trim());
    }
    return false;
}

const POINTER = /^@[^@\s]+@$/;
/** A plain date with no qualifier, calendar or range: `1900`, `MAR 1900`, `3 MAR 1900`. */
const PLAIN_DATE = /^((\d{1,2} )?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC) )?\d{1,4}$/i;

/**
 * A date phrase as 5.5.1 stores it, inside parentheses: those delimit it, so any
 * in the text go, as do control characters. Unlike the form, the text is not
 * shortened to 35 characters: an import keeps what the file holds.
 */
function phraseText(text: string): string {
    return text.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * Every tag, removed until none is left, so a nested one (`<scr<b>ipt>`) can't
 * reassemble into a tag. Text spelled with entities (`&lt;b&gt;`) is decoded
 * after this and stays text.
 */
function stripTags(html: string): string {
    let previous: string;
    let text = html;
    do {
        previous = text;
        text = text.replace(/<[^<>]*>/g, '');
    } while (text !== previous);
    return text.replace(/</g, '');
}

/**
 * A `MIME text/html` note as plain text. GEDCOM 7 allows a small HTML subset
 * (`p`, `br`, `b`, `i`, `u`, `sup`, `sub`); the app's notes are plain text.
 */
export function htmlNoteToText(html: string): string {
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p\s*>/gi, '\n\n')
        .replace(/[\s\S]*/, stripTags)
        .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
            if (name[0] === '#') {
                const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
                return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
            }
            return ENTITIES[name.toLowerCase()] ?? whole;
        })
        // An entity can spell a control character. Only line breaks are kept,
        // as LF: a CR left in the text would end the line in an export (see
        // `stripControlCharacters`).
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * A relative media path as a 7.0 file writes it, a URI reference
 * (`my%20photo.jpg`), as a file path. One that decodes to a control character
 * stays as written: a line break in a stored path would end the line in an export.
 */
function decodeRelativeFile(value: string): string {
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value) || !value.includes('%')) return value;
    try {
        const decoded = decodeURIComponent(value);
        return /[\u0000-\u001F\u007F]/.test(decoded) ? value : decoded;
    } catch {
        return value;
    }
}

export interface Gedcom7Normalized {
    lines: string[];
    /** Details with no 5.5.1 home, such as a translation of a note, not imported. */
    detailsDropped: number;
}

/**
 * Rewrite a GEDCOM 7 file's lines into 5.5.1 shapes (see the module comment).
 * Any other file's lines come back unchanged.
 *
 * One pass, without recursion, so a crafted file nested thousands of levels
 * deep costs linear time and no stack: each line is written by the loop, and a
 * rewrite only marks the lines it replaces as skipped or queues lines to add
 * after a subtree.
 */
export function normalizeGedcom7Lines(lines: string[]): Gedcom7Normalized {
    if (!isGedcom7(lines)) return { lines, detailsDropped: 0 };

    const parsed = lines.map(parseLine);
    const n = parsed.length;
    // Where each line's subtree ends (exclusive), in one reverse pass. A line
    // that doesn't parse belongs to the subtree above it.
    const ends = new Array<number>(n);
    const open: number[] = [];
    for (let i = n - 1; i >= 0; i--) {
        const level = parsed[i]?.level;
        if (level === undefined) { ends[i] = i + 1; continue; }
        // `open` holds later lines, nearest on top. The subtree ends at the
        // first later line whose level is no deeper than this one's.
        while (open.length && (parsed[open[open.length - 1]]!.level > level)) open.pop();
        ends[i] = open.length ? open[open.length - 1] : n;
        open.push(i);
    }
    /** The direct children of line `i`, by jumping subtree to subtree. */
    const childrenOf = (i: number): number[] => {
        const result: number[] = [];
        for (let j = i + 1; j < ends[i]; j = Math.max(ends[j], j + 1)) {
            if (parsed[j]?.level === parsed[i]!.level + 1) result.push(j);
        }
        return result;
    };

    const skip = new Uint8Array(n);
    const skipSubtree = (i: number) => { for (let j = i; j < ends[i]; j++) skip[j] = 1; };
    /** Lines to write just before index i (n: at the end). */
    const insertBefore = new Map<number, string[]>();
    const insert = (at: number, line: string) => {
        const queued = insertBefore.get(at);
        if (queued) queued.push(line); else insertBefore.set(at, [line]);
    };

    const out: string[] = [];
    let detailsDropped = 0;
    /** The open record's level-0 tag (after SNOTE → NOTE). */
    let record = '';

    for (let i = 0; i <= n; i++) {
        const queued = insertBefore.get(i);
        if (queued) out.push(...queued);
        if (i === n) break;
        if (skip[i]) continue;
        const l = parsed[i];
        if (!l) { out.push(lines[i]); continue; }
        if (l.level === 0) record = l.tag === 'SNOTE' ? 'NOTE' : l.tag;

        // `@VOID@` points at no record. A 5.5.1 pointer can't say that, so the
        // structure goes; anything under it (a PHRASE naming the person, a PAGE)
        // is counted.
        if (l.level > 0 && l.value === '@VOID@') {
            if (ends[i] > i + 1) detailsDropped++;
            skipSubtree(i);
            continue;
        }

        // A shared note is a 5.5.1 NOTE record; a pointer to one, a NOTE pointer.
        if (l.tag === 'SNOTE') l.tag = 'NOTE';

        if (l.tag === 'NOTE' && !POINTER.test(l.value)) {
            // A note's text, as plain text when its MIME says HTML. Its language
            // goes (5.5.1 has none) and a translation of it is counted.
            const children = childrenOf(i);
            const html = children.some((j) => parsed[j]!.tag === 'MIME' && parsed[j]!.value.trim().toLowerCase() === 'text/html');
            for (const j of children) {
                const tag = parsed[j]!.tag;
                if (tag === 'TRAN') detailsDropped++;
                if (tag === 'MIME' || tag === 'LANG' || tag === 'TRAN' || (html && tag === 'CONT')) skipSubtree(j);
            }
            if (!html) { out.push(formatLine(l)); continue; }
            const textParts = [l.value];
            for (const j of children) if (parsed[j]!.tag === 'CONT') textParts.push(parsed[j]!.value);
            const [first, ...rest] = htmlNoteToText(textParts.join('\n')).split('\n');
            // Decoded text that looks like a pointer (`&#64;I1&#64;`) would be
            // read as one: a leading space keeps it text.
            out.push(formatLine({ ...l, value: POINTER.test(first ?? '') ? ` ${first}` : first ?? '' }));
            for (const text of rest) out.push(formatLine({ level: l.level + 1, xref: null, tag: 'CONT', value: text }));
            continue;
        }

        if (l.tag === 'DATE') {
            // A phrase alone is a 5.5.1 date phrase, `(text)`; a phrase with a
            // plain date is 5.5.1's `INT date (text)`. Beside a qualified date or
            // a range it has no 5.5.1 form: under an event (level 2) it is kept
            // beside the date as `_PHRASE`, so the event's passthrough holds it;
            // elsewhere it is counted.
            const phraseAt = childrenOf(i).find((j) => parsed[j]!.tag === 'PHRASE');
            if (phraseAt !== undefined) {
                skipSubtree(phraseAt);
                const phrase = phraseText(parsed[phraseAt]!.value);
                const date = l.value.trim();
                if (phrase && !date) l.value = `(${phrase})`;
                else if (phrase && PLAIN_DATE.test(date)) l.value = `INT ${date} (${phrase})`;
                else if (phrase && l.level === 2) insert(ends[i], `2 _PHRASE ${phrase}`);
                else if (phrase) detailsDropped++;
            }
            out.push(formatLine(l));
            continue;
        }

        if (l.tag === 'NAME' && l.level === 1 && record === 'INDI') {
            // Each `2 TRAN` becomes a later `1 NAME` of its own, which the parser
            // imports as a name variant. Its language has no home and goes.
            for (const j of childrenOf(i)) {
                if (parsed[j]!.tag !== 'TRAN') continue;
                skipSubtree(j);
                const name = parsed[j]!.value.trim();
                if (name) insert(ends[i], `1 NAME ${name}`);
            }
            out.push(formatLine(l));
            continue;
        }

        if (l.tag === 'FILE') l.value = decodeRelativeFile(l.value);
        out.push(formatLine(l));
    }
    return { lines: out, detailsDropped };
}
