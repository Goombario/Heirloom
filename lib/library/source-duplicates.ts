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

function sameAuthorYear(a: SourceDuplicateInput, b: SourceDuplicateInput): boolean {
    const author = authorKey(a.Author);
    if (!author || author !== authorKey(b.Author)) return false;
    const wa = words(a.Title);
    const wb = words(b.Title);
    const ya = wa.filter((w) => YEAR.test(w)).sort().join(' ');
    if (!ya || ya !== wb.filter((w) => YEAR.test(w)).sort().join(' ')) return false;
    const rest = (ws: string[]) => new Set(ws.filter((w) => !YEAR.test(w) && !MINOR.has(w)));
    const ra = rest(wa);
    const rb = rest(wb);
    const [small, large] = ra.size <= rb.size ? [ra, rb] : [rb, ra];
    return small.size > 0 && [...small].every((w) => large.has(w));
}

function sameTitle(a: SourceDuplicateInput, b: SourceDuplicateInput): boolean {
    const t = sourceTitleKey(a.Title);
    if (!t || t !== sourceTitleKey(b.Title)) return false;
    const aa = authorKey(a.Author);
    const ab = authorKey(b.Author);
    return !aa || !ab || aa === ab;
}

/** Why two sources look like one, or null. */
export function sourceDuplicateReason(a: SourceDuplicateInput, b: SourceDuplicateInput): SourceDuplicateReason | null {
    if (a.Id === b.Id) return null;
    if (sameTitle(a, b)) return 'title';
    if (sameAuthorYear(a, b)) return 'authorYear';
    return null;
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
    for (const s of sources) parent.set(s.Id, s.Id);
    // Bucket by title key and by author so the pairing stays near-linear.
    const buckets = new Map<string, SourceDuplicateInput[]>();
    for (const s of sources) {
        for (const key of [`t:${sourceTitleKey(s.Title)}`, `a:${authorKey(s.Author)}`]) {
            if (key === 't:' || key === 'a:') continue;
            const list = buckets.get(key) ?? [];
            list.push(s);
            buckets.set(key, list);
        }
    }
    for (const list of buckets.values()) {
        for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
                const reason = sourceDuplicateReason(list[i], list[j]);
                if (!reason) continue;
                const ra = find(list[i].Id);
                const rb = find(list[j].Id);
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
