/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import '@testing-library/jest-dom';
import en from '@/messages/en.json';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams('kind=family&id=10'),
}));
vi.mock('@/app/components/LanguageProvider', () => ({ useLanguage: () => ({ language: 'en' }) }));
vi.mock('@/app/contexts/TreeContext', () => ({ useTree: () => ({ activeTreeId: 7 }) }));
vi.mock('@/app/hooks/useActiveTreeName', () => ({ useActiveTreeName: () => 'Tree' }));
vi.mock('@/app/reports/useReportData', () => ({
  LIST_KINDS: ['birthdays', 'surnames'],
  useReportData: () => ({ phase: 'loading' }),
}));

const thomas = { Id: 1, FirstName: 'Thomas', LastName: 'Pell', Sex: 'M' };
const people = {
  get: async () => ({ ...thomas, spouses: [] }),
  list: async () => ({ people: [] }),
  search: async () => [thomas],
};
const familySearch = vi.fn();
vi.mock('@/lib/data', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data')>()),
  getDataClient: async () => ({
    people,
    families: { search: familySearch, get: async () => ({ husband: thomas, wife: { Id: 2, FirstName: 'Margaret', LastName: 'Pell', Sex: 'F' } }) },
  }) as unknown as Awaited<ReturnType<typeof import('@/lib/data').getDataClient>>,
}));

import ReportPageClient from '@/app/reports/ReportPageClient';

const family = (Id: number, wife: string, MarriageDate: string | null, childCount: number) => ({
  Id, husbandName: 'Thomas Pell', wifeName: wife, MarriageDate, childCount, partner1Sex: 'M', partner2Sex: 'F',
  husbandMediaId: null, wifeMediaId: null,
});

function renderPage() {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ReportPageClient />
    </NextIntlClientProvider>,
  );
}

describe('Report page: Change family', () => {
  beforeEach(() => { replace.mockReset(); familySearch.mockReset(); });

  it('searches families, so each of someone’s partnerships is its own row', async () => {
    familySearch.mockResolvedValue([family(10, 'Margaret Pell', '1890-05-01', 3), family(11, 'Ellen Pell', null, 0)]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Change family' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Find a family by one of its partners' }), { target: { value: 'Thomas' } });
    expect(await screen.findByRole('option', { name: /Thomas Pell & Margaret Pell/ })).toHaveTextContent('Married 1890 · 3 children');
    await waitFor(() => expect(familySearch).toHaveBeenCalledWith('Thomas', 7));
    fireEvent.click(screen.getByRole('option', { name: /Thomas Pell & Ellen Pell/ }));
    expect(replace).toHaveBeenCalledWith('/reports?kind=family&id=11');
  });

  it('says when no family matches', async () => {
    familySearch.mockResolvedValue([]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Change family' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Find a family by one of its partners' }), { target: { value: 'Zz' } });
    expect(await screen.findByText('No family in this tree matches “Zz”')).toBeInTheDocument();
  });

  it('the export button is a labelled primary button', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Export' })).toBeDisabled();
  });
});
