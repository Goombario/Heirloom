import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { walk } from './fs-walk.mjs';
import { scanTranslationKeys, type DynamicUse, type KeyUse } from './i18n-used-keys';

/**
 * Orphaned message keys (#256): keys in messages/en.json that no code appears to
 * use. A census, never a gate: keys built at run time can't be proved used, so
 * every candidate needs a person to confirm it before deletion.
 *
 * A key is
 * - **used** when a resolved translator names it literally (`t('key')`, see
 *   i18n-used-keys.ts), or names an object above it (`t.raw('group')`);
 * - **dynamic** when a template key could build it (`t(\`status_${s}\`)` covers
 *   every `status_*` key in that namespace), or its last segment appears as a
 *   quoted string anywhere in app/ or lib/ (key lists such as
 *   `['marriage', 'divorce']`, translators passed as props, `t.has('key')`);
 * - an **orphan candidate** otherwise.
 *
 * Candidates whose last segment appears nowhere in the code are **dead**
 * (`findDeadMessageKeys`); a unit test fails on those (#434).
 */

export interface OrphanCensus {
    total: number;
    used: number;
    dynamic: number;
    orphans: string[];
}

/** Every string leaf of a message catalog, as `a.b.c` paths. */
export function messageKeys(catalog: unknown, prefix = ''): string[] {
    if (!catalog || typeof catalog !== 'object') return [];
    return Object.entries(catalog as Record<string, unknown>).flatMap(([k, v]) => {
        const path = prefix ? `${prefix}.${k}` : k;
        return typeof v === 'string' ? [path] : messageKeys(v, path);
    });
}

/** The fixed text a template key starts with, as a full-path prefix; null for any other dynamic key. */
export function dynamicPrefix(use: Pick<DynamicUse, 'namespace' | 'expression'>): string | null {
    const match = /^`([^`$]*)\$\{/.exec(use.expression.trim());
    return match ? `${use.namespace}.${match[1]}` : null;
}

function quotedTokens(corpus: string): Set<string> {
    const tokens = new Set<string>();
    for (const m of corpus.matchAll(/(['"`])([A-Za-z0-9_.-]+)\1/g)) tokens.add(m[2]);
    return tokens;
}

export function findOrphanMessageKeys(input: {
    catalog: unknown;
    uses: Pick<KeyUse, 'key'>[];
    dynamic: Pick<DynamicUse, 'namespace' | 'expression'>[];
    corpus: string;
}): OrphanCensus {
    const keys = messageKeys(input.catalog);
    const named = new Set(input.uses.map((u) => u.key));
    const prefixes = input.dynamic.map(dynamicPrefix).filter((p): p is string => p !== null);
    const tokens = quotedTokens(input.corpus);
    let used = 0;
    let dynamic = 0;
    const orphans: string[] = [];
    for (const key of keys) {
        const parts = key.split('.');
        if (parts.some((_, i) => named.has(parts.slice(0, i + 1).join('.')))) used++;
        else if (prefixes.some((p) => key.startsWith(p)) || tokens.has(parts[parts.length - 1])) dynamic++;
        else orphans.push(key);
    }
    return { total: keys.length, used, dynamic, orphans };
}

/**
 * The census orphans that are surely dead (#434): the key's last segment appears
 * nowhere in the corpus, not even as a bare word; no template or string
 * concatenation anywhere starts or ends with three or more of its characters;
 * and it is not two quoted strings joined by an underscore.
 * Unlike the census, this is strict enough to gate on.
 */
export function findDeadMessageKeys(orphans: readonly string[], corpus: string): string[] {
    const words = new Set(corpus.match(/[A-Za-z0-9_]+/g) ?? []);
    const heads = [...corpus.matchAll(/`([A-Za-z0-9_.]*)\$\{/g), ...corpus.matchAll(/['"]([A-Za-z0-9_.]+)['"]\s*\+/g)]
        .map((m) => m[1].split('.').pop()!).filter((h) => h.length >= 3);
    const tails = [...corpus.matchAll(/\}([A-Za-z0-9_.]+)`/g), ...corpus.matchAll(/\+\s*['"]([A-Za-z0-9_.]+)['"]/g)]
        .map((m) => m[1].split('.').pop()!).filter((t) => t.length >= 3);
    // Two quoted parts joined by an underscore at run time (`${base}_${word}`).
    const quoted = quotedTokens(corpus);
    const joined = (leaf: string) => [...leaf.matchAll(/_/g)].some((m) => quoted.has(leaf.slice(0, m.index)) && quoted.has(leaf.slice(m.index + 1)));
    return orphans.filter((key) => {
        const leaf = key.split('.').pop()!;
        return !words.has(leaf) && !heads.some((h) => leaf.startsWith(h)) && !tails.some((t) => leaf.endsWith(t)) && !joined(leaf);
    });
}

/** Scan app/ and lib/ against messages/en.json from `root`. */
export function censusOrphanMessageKeys(root = process.cwd()): OrphanCensus & { dead: string[] } {
    const uses: KeyUse[] = [];
    const dynamic: DynamicUse[] = [];
    const sources: string[] = [];
    for (const dir of ['app', 'lib']) {
        for (const file of (walk(join(root, dir), ['.ts', '.tsx']) as string[]).filter((p) => !p.endsWith('.d.ts'))) {
            const source = readFileSync(file, 'utf8');
            sources.push(source);
            const result = scanTranslationKeys(relative(root, file), source);
            uses.push(...result.uses);
            dynamic.push(...result.dynamic);
        }
    }
    const catalog = JSON.parse(readFileSync(join(root, 'messages', 'en.json'), 'utf8')) as unknown;
    const corpus = sources.join('\n');
    const census = findOrphanMessageKeys({ catalog, uses, dynamic, corpus });
    return { ...census, dead: findDeadMessageKeys(census.orphans, corpus) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { total, used, dynamic, orphans, dead } = censusOrphanMessageKeys();
    if (dead.length) console.log(`Dead message keys (no code names them; delete from en, fr and ru): ${dead.join(', ')}`);
    console.log(`Orphaned message key candidates: ${orphans.length}/${total} (${used} used by name, ${dynamic} possibly built at run time)`);
    console.log('  NOTE: candidates only. Confirm each is unused before deleting it from en, fr and ru.');
    for (const key of orphans) console.log(`  ${key}`);
}
