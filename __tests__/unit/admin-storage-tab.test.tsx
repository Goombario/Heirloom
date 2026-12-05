/** @vitest-environment happy-dom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { StorageTab } from '@/app/members/StorageTab';
import { MediaLimitDialog } from '@/app/members/LimitDialogs';
import type { MemberListRow } from '@/lib/db/queries/members';
import type { StorageOverview } from '@/lib/services/members';

const MB = 1024 * 1024;

function member(over: Partial<MemberListRow>): MemberListRow {
  return {
    Id: 1, Email: 'mara@example.org', UserId: 1, GoogleId: 'g', Role: 'member', Status: 'active', Origin: 'invite',
    InvitedBy: null, CreatedAt: '2026-11-01', UpdatedAt: '2026-11-01', ActivatedAt: null, LastSignInAt: null, RevokedAt: null,
    MediaLimitBytes: null, MediaUnlimited: false, StorageBytes: 0, Name: 'Mara Linden', InvitedByName: null, InvitedByEmail: null,
    TreesOwned: 1, TreesEdit: 0, TreesContribute: 0, TreesView: 0,
    ...over,
  };
}

const overview: StorageOverview = {
  defaultLimitBytes: 500 * MB, defaultSaved: false, totalBytes: 600 * MB, treeCount: 4, disk: { freeBytes: 4 * 1024 * MB, totalBytes: 5 * 1024 * MB },
};

const members = [
  member({ Id: 1, Name: 'Mara Linden', StorageBytes: 450 * MB, TreesOwned: 2 }),
  member({ Id: 2, Name: 'Jon Hale', Email: 'jon@example.org', UserId: 2, StorageBytes: 64 * MB, MediaLimitBytes: 1024 * MB }),
  member({ Id: 3, Name: 'Sam Ortiz', Email: 'sam@example.org', UserId: 3, StorageBytes: 33 * MB, MediaUnlimited: true }),
  member({ Id: 4, Name: 'Elin Hale', Email: 'elin@example.org', UserId: 4, TreesOwned: 0 }),
];

const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('Admin Storage tab (#288, #292)', () => {
  it('shows one row per person by space used, their limit, and who is near it', () => {
    wrap(<StorageTab members={members} overview={overview} failed={false} meId={1} onRetry={() => {}} onChangeLimit={() => {}} onChangeDefault={() => {}} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual([
      expect.stringContaining('Mara Linden'), expect.stringContaining('Jon Hale'), expect.stringContaining('Sam Ortiz'), expect.stringContaining('Elin Hale'),
    ]);
    expect(within(rows[1]).getByText('Own limit')).toBeInTheDocument();
    expect(within(rows[2]).getByText('No limit')).toBeInTheDocument();
    // 450 of 500 MB is 90%: near the limit, and the tile names her.
    expect(within(rows[0]).getByText('90%')).toBeInTheDocument();
    expect(screen.getByText('Mara Linden is at 90%')).toBeInTheDocument();
    expect(screen.getByText(/Each person can hold/)).toHaveTextContent('500 MB');
    // No tree names anywhere: a count only.
    expect(within(rows[0]).getByText('2')).toBeInTheDocument();
  });

  it('filters to people near their limit and to own limits', () => {
    wrap(<StorageTab members={members} overview={overview} failed={false} meId={1} onRetry={() => {}} onChangeLimit={() => {}} onChangeDefault={() => {}} />);
    // The tables' Filters button: the choices, with counts, in its popover.
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Storage' }));
    fireEvent.click(screen.getByRole('option', { name: /^Near limit/ }));
    expect(screen.getAllByRole('row')).toHaveLength(2);
    fireEvent.click(screen.getByRole('combobox', { name: 'Storage' }));
    fireEvent.click(screen.getByRole('option', { name: /^Own limit/ }));
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('opens Change storage limit from the row menu', () => {
    const onChangeLimit = vi.fn();
    wrap(<StorageTab members={members} overview={overview} failed={false} meId={1} onRetry={() => {}} onChangeLimit={onChangeLimit} onChangeDefault={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Jon Hale/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change storage limit…' }));
    expect(onChangeLimit).toHaveBeenCalledWith(expect.objectContaining({ Id: 2 }));
  });
});

describe('Change storage limit dialog (#292)', () => {
  it('warns before a limit below what they use, and saves their own size in bytes', async () => {
    const onSave = vi.fn(async () => {});
    wrap(<MediaLimitDialog member={members[1]} defaultBytes={500 * MB} onClose={() => {}} onSave={onSave} />);
    expect(screen.getByRole('radio', { name: /Set their own limit/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(screen.getByLabelText('Their own limit in MB'), { target: { value: '50' } });
    expect(screen.getByText(/Jon already uses 64 MB\. Nothing is deleted/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save limit' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith('own', 50 * MB));
  });

  it('saves No limit and the default without a size', async () => {
    const onSave = vi.fn(async () => {});
    wrap(<MediaLimitDialog member={members[1]} defaultBytes={500 * MB} onClose={() => {}} onSave={onSave} />);
    fireEvent.click(screen.getByRole('radio', { name: /No limit/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save limit' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith('none', undefined));
  });
});
