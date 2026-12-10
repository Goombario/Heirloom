/**
 * @vitest-environment happy-dom
 *
 * A case warmed by a hover (or read earlier) paints at once from the cache and is
 * refreshed in the background. Mocks as in useCaseDetail.not-found.test.ts.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const casesGet = vi.fn();
const client = { cases: { get: casesGet } };
vi.mock('@/lib/data', () => ({
    DATA_MODE: 'remote',
    getDataClient: () => Promise.resolve(client),
}));
vi.mock('@/app/contexts/TreeContext', () => ({
    useTree: () => ({ activeTreeId: 3, activePermission: 'owner', currentUserId: 1 }),
}));
const routerObj = { replace: vi.fn(), push: vi.fn() };
const searchParams = { get: (k: string) => (k === 'id' ? '42' : null) };
vi.mock('next/navigation', () => ({
    useRouter: () => routerObj,
    useSearchParams: () => searchParams,
}));
const stableT = (key: string) => key;
vi.mock('next-intl', () => ({ useTranslations: () => stableT }));

import { dataCache } from '@/lib/data/cache';
import { useCaseDetail } from '@/app/cases/view/useCaseDetail';
import { caseKey, loadCase, prefetchCase } from '@/app/cases/view/caseCache';

const theCase = {
    Id: 42, UserId: 1, Title: 'Where was Anna born?', Description: null, Status: 'in_progress', Tags: [],
    CreatedAt: '2026-12-01T00:00:00Z', UpdatedAt: '2026-12-01T00:00:00Z',
    people: [], media: [], citations: [], comments: [],
};

describe('case cache', () => {
    beforeEach(() => {
        dataCache.clear();
        casesGet.mockReset().mockResolvedValue(theCase);
    });

    it('a prefetch and the page share one read', async () => {
        prefetchCase(42, 3);
        await loadCase(42, 3);
        expect(casesGet).toHaveBeenCalledTimes(1);
        expect(dataCache.get(caseKey(3, 42))).toEqual(theCase);
    });

    it('paints a warmed case with no loading state, then refreshes it', async () => {
        dataCache.set(caseKey(3, 42), theCase);
        const { result } = renderHook(() => useCaseDetail());
        expect(result.current.loading).toBe(false);
        expect(result.current.caseData?.Title).toBe('Where was Anna born?');
        await waitFor(() => expect(casesGet).toHaveBeenCalledTimes(1));
    });

    it('loads a cold case as before', async () => {
        const { result } = renderHook(() => useCaseDetail());
        expect(result.current.loading).toBe(true);
        await waitFor(() => expect(result.current.caseData?.Id).toBe(42));
    });
});
