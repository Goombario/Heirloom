/** @vitest-environment happy-dom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Media } from '@/lib/db/schema';

// Links out of the photo viewer are client navigations that warm the record's page,
// and the viewer closes once the address moves (prefetch gaps, item 1).
const nav = vi.hoisted(() => ({ path: '/people/view', search: 'id=1' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/app/components/lightbox/MobileLightbox', () => ({ default: () => null }));
vi.mock('@/app/components/lightbox/PhotoStage', () => ({ default: () => null }));
vi.mock('@/app/components/lightbox/EvidencePanel', () => ({ default: () => null }));
vi.mock('@/app/components/lightbox/WhoIsThisModal', () => ({ default: () => null }));
vi.mock('@/lib/data', () => ({ DATA_MODE: 'http', getDataClient: async () => ({ media: { listTags: async () => [] } }) }));
const prefetchPerson = vi.fn();
const prefetchFamily = vi.fn();
vi.mock('@/app/people/view/personCache', () => ({ prefetchPerson: (...a: unknown[]) => prefetchPerson(...a) }));
vi.mock('@/app/families/view/familyCache', () => ({ prefetchFamily: (...a: unknown[]) => prefetchFamily(...a) }));

import MediaLightbox from '@/app/components/lightbox/MediaLightbox';
import { LightboxLink, LightboxTreeContext } from '@/app/components/lightbox/LightboxLink';

const items = [{ Id: 10, Title: 'Photo', MimeType: 'image/jpeg' }] as unknown as Media[];

describe('links out of the photo viewer', () => {
  beforeEach(() => { prefetchPerson.mockClear(); prefetchFamily.mockClear(); nav.path = '/people/view'; nav.search = 'id=1'; });

  it('warms the person on focus, in the viewer\'s tree', () => {
    render(<LightboxTreeContext.Provider value={4}><LightboxLink href="/people/view?id=9" warm={{ person: 9 }}>Anna</LightboxLink></LightboxTreeContext.Provider>);
    fireEvent.focus(screen.getByRole('link', { name: 'Anna' }));
    expect(prefetchPerson).toHaveBeenCalledWith(9, 4);
  });

  it('warms a family on hover once the pointer rests', () => {
    vi.useFakeTimers();
    try {
      render(<LightboxLink href="/families/view?id=3" warm={{ family: 3 }}>The Bergs</LightboxLink>);
      fireEvent.mouseEnter(screen.getByRole('link', { name: 'The Bergs' }));
      expect(prefetchFamily).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(100); });
      expect(prefetchFamily).toHaveBeenCalledWith(3, null);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the viewer once the address changes, and not before', () => {
    const onClose = vi.fn();
    const props = { items, index: 0, treeId: 1, canDelete: false, onClose, onChangeIndex: vi.fn() };
    const { rerender } = render(<MediaLightbox {...props} />);
    expect(onClose).not.toHaveBeenCalled();
    nav.search = 'id=9';
    rerender(<MediaLightbox {...props} />);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
