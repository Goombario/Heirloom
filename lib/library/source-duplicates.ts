import { foldForSearch } from '@/lib/utils/search-fold';

/**
 * Likely duplicate sources (#489). Pure: the Library's source list goes in, groups
 * come out. Two sources are a likely pair when either
 *   - their titles match once case, accents, punctuation, "&" and a leading
 *     "the", "a" or "an" are set aside, and their authors don't differ; or
 *   - they have the same author and the same year in the title, and every other
 *     word of one title is in the other ("1881 England Census" and "1881 England,
 *     Wales & Scotland Census").
 * Pairs that share a source join one group.
 */

export interface SourceDuplicateInput {
    Id: number;
    Title: string | null;
    Author: string | null;
}

export type SourceDuplicateReason = 'title' | 'authorYear';

export interface SourceDuplicateGroup {
    reason: SourceDuplicateReason;
    /** Source ids, in the order given. */
    ids: number[];
}

const LEADING_ARTICLE = /^(the|a|an) /;

function words(text: string | null): string[] {
    const folded = foldForSearch(text ?? '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return folded ? folded.split(' ') : [];
}

/** The title as compared: folded, punctuation and a leading article dropped. */
export function sourceTitleKey(title: string | null): string {
    return words(title).join(' ').replace(LEADING_ARTICLE, '');
}

const authorKey = (author: string | null) => words(author).join(' ');

const YEAR = /^\d{4}$/;
const MINOR = new Set(['and', 'of', 'the', 'a', 'an', 'in', 'for']);

/** What a source is compared by, worked out once per source. */
interface Features {
    title: string;
    author: string;
    years: string;
    rest: Set<string>;
}

function featuresOf(s: SourceDuplicateInput): Features {
    const ws = words(s.Title);
    return {
        title: ws.join(' ').replace(LEADING_ARTICLE, ''),
        author: authorKey(s.Author),
        years: ws.filter((w) => YEAR.test(w)).sort().join(' '),
        rest: new Set(ws.filter((w) => !YEAR.test(w) && !MINOR.has(w))),
    };
}

function reasonFor(a: Features, b: Features): SourceDuplicateReason | null {
    if (a.title && a.title === b.title && (!a.author || !b.author || a.author === b.author)) return 'title';
    if (!a.author || a.author !== b.author || !a.years || a.years !== b.years) return null;
    const [small, large] = a.rest.size <= b.rest.size ? [a.rest, b.rest] : [b.rest, a.rest];
    return small.size > 0 && [...small].every((w) => large.has(w)) ? 'authorYear' : null;
}

/** Why two sources look like one, or null. */
export function sourceDuplicateReason(a: SourceDuplicateInput, b: SourceDuplicateInput): SourceDuplicateReason | null {
    if (a.Id === b.Id) return null;
    return reasonFor(featuresOf(a), featuresOf(b));
}

/** Groups of likely duplicates; a group's reason is its first pair's. */
export function findSourceDuplicates(sources: readonly SourceDuplicateInput[]): SourceDuplicateGroup[] {
    const parent = new Map<number, number>();
    const find = (id: number): number => {
        let r = id;
        while (parent.get(r) !== r) r = parent.get(r)!;
        parent.set(id, r);
        return r;
    };
    const reasons = new Map<number, SourceDuplicateReason>();
    const features = new Map<number, Features>();
    for (const s of sources) {
        parent.set(s.Id, s.Id);
        features.set(s.Id, featuresOf(s));
    }
    // Only sources that can pair share a bucket: the same title, or the same author
    // and the same years. That keeps one prolific author from pairing everything.
    const buckets = new Map<string, number[]>();
    const add = (key: string, id: number) => {
        const list = buckets.get(key) ?? [];
        list.push(id);
        buckets.set(key, list);
    };
    for (const s of sources) {
        const f = features.get(s.Id)!;
        if (f.title) add(`t:${f.title}`, s.Id);
        if (f.author && f.years) add(`a:${f.author}|${f.years}`, s.Id);
    }
    for (const list of buckets.values()) {
        for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
                if (list[i] === list[j]) continue;
                const reason = reasonFor(features.get(list[i])!, features.get(list[j])!);
                if (!reason) continue;
                const ra = find(list[i]);
                const rb = find(list[j]);
                if (ra === rb) continue;
                parent.set(rb, ra);
                reasons.set(ra, reasons.get(ra) ?? reasons.get(rb) ?? reason);
            }
        }
    }
    const groups = new Map<number, number[]>();
    for (const s of sources) {
        const r = find(s.Id);
        const g = groups.get(r) ?? [];
        g.push(s.Id);
        groups.set(r, g);
    }
    return [...groups.entries()]
        .filter(([, ids]) => ids.length > 1)
        .map(([root, ids]) => ({ reason: reasons.get(root) ?? 'title', ids }));
}
