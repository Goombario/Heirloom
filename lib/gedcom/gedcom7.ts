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
 * A `MIME text/html` note as plain text. GEDCOM 7 allows a small HTML subset
 * (`p`, `br`, `b`, `i`, `u`, `sup`, `sub`); the app's notes are plain text.
 */
export function htmlNoteToText(html: string): string {
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p\s*>/gi, '\n\n')
        .replace(/<[^>]*>/g, '')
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
 */
export function normalizeGedcom7Lines(lines: string[]): Gedcom7Normalized {
    if (!isGedcom7(lines)) return { lines, detailsDropped: 0 };

    const parsed = lines.map(parseLine);
    const out: string[] = [];
    let detailsDropped = 0;
    /** The open record's level-0 tag (after SNOTE → NOTE). */
    let record = '';

    /** Index just past the subtree that starts at `i`. */
    const subtreeEnd = (i: number): number => {
        const level = parsed[i]!.level;
        let j = i + 1;
        while (j < parsed.length && (parsed[j] === null || parsed[j]!.level > level)) j++;
        return j;
    };
    /** Indexes of the direct children of the line at `i`. */
    const childrenOf = (i: number): number[] => {
        const level = parsed[i]!.level;
        const end = subtreeEnd(i);
        const result: number[] = [];
        for (let j = i + 1; j < end; j++) if (parsed[j]?.level === level + 1) result.push(j);
        return result;
    };
    /** Copy lines [from, to) through this pass. */
    const emitRange = (from: number, to: number) => {
        for (let j = from; j < to; ) j = emit(j);
    };

    /** Writes the line at `i` (and whatever it owns); returns the next index to write. */
    function emit(i: number): number {
        const l = parsed[i];
        if (!l) { out.push(lines[i]); return i + 1; }
        if (l.level === 0) record = l.tag === 'SNOTE' ? 'NOTE' : l.tag;

        // `@VOID@` points at no record. A 5.5.1 pointer can't say that, so the
        // structure goes; anything under it (a PHRASE naming the person, a PAGE)
        // is counted.
        if (l.level > 0 && l.value === '@VOID@') {
            const end = subtreeEnd(i);
            if (end > i + 1) detailsDropped++;
            return end;
        }

        // A shared note is a 5.5.1 NOTE record; a pointer to one, a NOTE pointer.
        if (l.tag === 'SNOTE') l.tag = 'NOTE';

        if (l.tag === 'NOTE' && !POINTER.test(l.value)) return emitNote(i, l);
        if (l.tag === 'DATE') return emitDate(i, l);
        if (l.tag === 'NAME' && l.level === 1 && record === 'INDI') return emitName(i, l);
        if (l.tag === 'FILE') {
            out.push(formatLine({ ...l, value: decodeRelativeFile(l.value) }));
            return i + 1;
        }
        out.push(formatLine(l));
        return i + 1;
    }

    /**
     * A note's text, as plain text when its MIME says HTML. Its language goes
     * (5.5.1 has none) and a translation of it is counted.
     */
    function emitNote(i: number, l: Line): number {
        const children = childrenOf(i);
        const mime = children.map((j) => parsed[j]!).find((c) => c.tag === 'MIME');
        const html = mime?.value.trim().toLowerCase() === 'text/html';
        const end = subtreeEnd(i);
        if (html) {
            const textParts = [l.value];
            for (const j of children) if (parsed[j]!.tag === 'CONT') textParts.push(parsed[j]!.value);
            const [first, ...rest] = htmlNoteToText(textParts.join('\n')).split('\n');
            out.push(formatLine({ ...l, value: first ?? '' }));
            for (const text of rest) out.push(formatLine({ level: l.level + 1, xref: null, tag: 'CONT', value: text }));
        } else {
            out.push(formatLine(l));
        }
        for (const j of children) {
            const c = parsed[j]!;
            const childEnd = subtreeEnd(j);
            if (c.tag === 'MIME' || c.tag === 'LANG' || (html && c.tag === 'CONT')) continue;
            if (c.tag === 'TRAN') { detailsDropped++; continue; }
            emitRange(j, childEnd);
        }
        return end;
    }

    /**
     * `DATE … / PHRASE …`. A phrase alone is a 5.5.1 date phrase, `(text)`; a
     * phrase with a plain date is 5.5.1's `INT date (text)`. A phrase beside a
     * qualified date or a range has no 5.5.1 form: under an event (level 2) it is
     * kept beside the date as `_PHRASE`, so the event's passthrough holds it;
     * elsewhere it is counted.
     */
    function emitDate(i: number, l: Line): number {
        const children = childrenOf(i);
        const phraseAt = children.find((j) => parsed[j]!.tag === 'PHRASE');
        const end = subtreeEnd(i);
        if (phraseAt === undefined) {
            out.push(formatLine(l));
            emitRange(i + 1, end);
            return end;
        }
        const phrase = phraseText(parsed[phraseAt]!.value);
        const date = l.value.trim();
        let kept = true;
        let value = date;
        if (phrase && !date) value = `(${phrase})`;
        else if (phrase && PLAIN_DATE.test(date)) value = `INT ${date} (${phrase})`;
        else if (phrase) kept = false;
        out.push(formatLine({ ...l, value }));
        for (const j of children) if (j !== phraseAt) emitRange(j, subtreeEnd(j));
        if (!kept) {
            if (l.level === 2) out.push(`2 _PHRASE ${phrase}`);
            else detailsDropped++;
        }
        return end;
    }

    /**
     * A person's `1 NAME` with `2 TRAN` translations: each translation becomes a
     * later `1 NAME` of its own, which the parser imports as a name variant. Its
     * language has no home on a variant and goes.
     */
    function emitName(i: number, l: Line): number {
        const end = subtreeEnd(i);
        const translations: string[] = [];
        out.push(formatLine(l));
        for (const j of childrenOf(i)) {
            const c = parsed[j]!;
            if (c.tag === 'TRAN') {
                if (c.value.trim()) translations.push(c.value.trim());
                continue;
            }
            emitRange(j, subtreeEnd(j));
        }
        for (const name of translations) out.push(`1 NAME ${name}`);
        return end;
    }

    for (let i = 0; i < parsed.length; ) i = emit(i);
    return { lines: out, detailsDropped };
}
