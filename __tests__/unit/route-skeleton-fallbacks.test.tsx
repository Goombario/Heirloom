/** @vitest-environment happy-dom */
// The People, Families, Data checks and place pages' Suspense fallbacks were
// `null`: on a first visit, while the page's code downloaded, only the nav bar
// and the background showed. These assert the fallbacks draw the loading shape.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import '@testing-library/jest-dom';
import en from '@/messages/en.json';

vi.mock('@/app/components/LanguageProvider', () => ({
  useLanguage: () => ({ language: 'en' }),
}));
vi.mock('@/app/hooks/useActiveTreeName', () => ({ useActiveTreeName: () => 'Family tree' }));

import { ListPageSkeleton } from '@/app/components/ListPageSkeleton';
import { PlaceShellSkeleton } from '@/app/places/view/PlaceDetailSkeleton';

function renderIntl(ui: React.ReactElement) {
  return render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);
}

describe('route Suspense fallbacks', () => {
  it.each([
    ['people', en.people.title],
    ['families', en.families.title],
  ] as const)('%s draws the band, the rows and a busy page', (namespace, title) => {
    const { container } = renderIntl(<ListPageSkeleton namespace={namespace} />);
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    expect(screen.getByText('Family tree')).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.querySelectorAll('.skeleton, [class*="skeleton"]').length).toBeGreaterThan(4);
  });

  it('data checks names the Tools section above its title', () => {
    renderIntl(<ListPageSkeleton namespace="dataChecks" tools />);
    expect(screen.getByText(en.dataChecks.title)).toBeInTheDocument();
    expect(screen.getByText(en.nav.tools)).toBeInTheDocument();
  });

  it('the place page draws its cover and body shapes', () => {
    const { getByTestId } = renderIntl(<PlaceShellSkeleton />);
    expect(getByTestId('place-cover-skeleton')).toBeInTheDocument();
    expect(screen.getAllByRole('status', { name: en.places.loading }).length).toBeGreaterThan(0);
  });
});
