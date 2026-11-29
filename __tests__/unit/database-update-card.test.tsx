/** @vitest-environment happy-dom */

import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { DONE_FOR_MS, SHOW_AFTER_MS, UpdateCard } from '@/app/components/DatabaseUpdateCard';
import type { UpgradeStatus } from '@/lib/db/upgrade-status';

vi.mock('@/lib/data', () => ({ DATA_MODE: 'local' }));

function setup(initial: UpgradeStatus) {
    const ui = (s: UpgradeStatus) => <NextIntlClientProvider locale="en" messages={en}><UpdateCard status={s} /></NextIntlClientProvider>;
    const r = render(ui(initial));
    return (next: UpgradeStatus) => r.rerender(ui(next));
}

describe('database update card (#283)', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('never shows for an update quicker than half a second', () => {
        const update = setup({ state: 'updating' });
        act(() => { vi.advanceTimersByTime(SHOW_AFTER_MS - 100); });
        update({ state: 'done' });
        act(() => { vi.advanceTimersByTime(1000); });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('shows a slow schema update with a spinner only, then Updated, then fades away', () => {
        const update = setup({ state: 'updating' });
        act(() => { vi.advanceTimersByTime(SHOW_AFTER_MS); });
        expect(screen.getByText('Updating your tree for this version of Heirloom')).toBeInTheDocument();
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
        update({ state: 'done' });
        expect(screen.getByText('Updated')).toBeInTheDocument();
        act(() => { vi.advanceTimersByTime(DONE_FOR_MS); });
        act(() => { vi.advanceTimersByTime(300); });
        expect(screen.queryByText('Updated')).not.toBeInTheDocument();
    });

    it('counts the conversion steps', () => {
        const update = setup({ state: 'updating', step: 1 });
        act(() => { vi.advanceTimersByTime(SHOW_AFTER_MS); });
        update({ state: 'updating', step: 2 });
        expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    });

    it('asks to close other tabs while one holds the database', () => {
        setup({ state: 'waiting' });
        act(() => { vi.advanceTimersByTime(SHOW_AFTER_MS); });
        expect(screen.getByText('Close other Heirloom tabs to finish updating')).toBeInTheDocument();
    });

    it('says when there is no room, at once, with Try again', () => {
        setup({ state: 'no-space' });
        expect(screen.getByText('Not enough space to update your tree')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
});
