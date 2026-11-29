/** @vitest-environment happy-dom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { RecoveryScreen, errorDetails } from '@/app/components/DatabaseRecovery';
import { classifyOpenFailure, clearOpenFailure, getOpenFailure, noteOpenFailure, UnreadableDatabaseError, type OpenFailure } from '@/lib/db/open-failure';

const db = vi.hoisted(() => ({ eraseLocalDatabase: vi.fn(async () => {}), recoverFromBackup: vi.fn(async () => {}), warmDb: vi.fn() }));
vi.mock('@/lib/db/connection.pglite', () => db);
vi.mock('@/lib/data', () => ({ DATA_MODE: 'local' }));
vi.mock('@/lib/desktop', () => ({ isDesktopApp: () => false }));
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const zipCheck = vi.hoisted(() => ({ ok: true }));
vi.mock('jszip', () => ({ default: { loadAsync: vi.fn(async () => ({})) } }));
vi.mock('@/lib/gedcom/zip-bundle', () => ({ openGedcomZip: vi.fn(async () => (zipCheck.ok ? { layout: {} } : { error: 'no_ged' })) }));

const wrap = (failure: OpenFailure) => render(
    <NextIntlClientProvider locale="en" messages={en}><RecoveryScreen failure={failure} /></NextIntlClientProvider>,
);
const fail = (kind: OpenFailure['kind']): OpenFailure => ({ kind, message: 'Error: boom', storedMajor: 18 });

describe('sorting an open failure (#294)', () => {
    it('reads damage, quota and unknown engines, and a repeat as still', () => {
        expect(classifyOpenFailure(new Error('could not read block 12 in file "base/1/2"'), false)).toBe('damaged');
        // The browser's generic IndexedDB failure is often transient: Reload first.
        expect(classifyOpenFailure(new Error('Internal error opening backing store for indexedDB.open.'), false)).toBe('reload');
        expect(classifyOpenFailure(new DOMException('full', 'QuotaExceededError'), false)).toBe('no-space');
        expect(classifyOpenFailure(new UnreadableDatabaseError(18), true)).toBe('unreadable');
        expect(classifyOpenFailure(new Error('Failed to fetch dynamically imported module'), false)).toBe('reload');
        expect(classifyOpenFailure(new Error('Failed to fetch dynamically imported module'), true)).toBe('still');
    });

    it('remembers a failure for the session until an open succeeds', () => {
        sessionStorage.clear();
        noteOpenFailure(new Error('x'), null);
        expect(getOpenFailure()?.kind).toBe('reload');
        // A second failure in the same page load is still the first one.
        noteOpenFailure(new Error('x'), null);
        expect(getOpenFailure()?.kind).toBe('reload');
        clearOpenFailure();
        expect(getOpenFailure()).toBeNull();
        noteOpenFailure(new UnreadableDatabaseError(18), null);
        expect(getOpenFailure()).toMatchObject({ kind: 'unreadable', storedMajor: 18 });
        clearOpenFailure();
    });
});

describe('the recovery screen (#294)', () => {
    beforeEach(() => { vi.clearAllMocks(); });

    it('offers Reload and the details the first time', () => {
        wrap(fail('reload'));
        expect(screen.getByRole('heading', { name: 'Heirloom couldn’t finish starting' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Restore from a backup' })).not.toBeInTheDocument();
    });

    it('offers only Try again when out of space', () => {
        wrap(fail('no-space'));
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start empty' })).not.toBeInTheDocument();
    });

    it("says it can't read the data, and Start empty waits for ERASE", async () => {
        wrap(fail('unreadable'));
        expect(screen.getByRole('heading', { name: 'Heirloom can’t read the tree data on this device' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Start empty' }));
        const go = screen.getByRole('button', { name: 'Erase and start empty' });
        expect(go).toBeDisabled();
        fireEvent.change(screen.getByLabelText(/Type ERASE/), { target: { value: 'erase' } });
        expect(go).toBeEnabled();
        const reload = vi.fn();
        Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
        fireEvent.click(go);
        await waitFor(() => expect(db.eraseLocalDatabase).toHaveBeenCalled());
        await waitFor(() => expect(reload).toHaveBeenCalled());
    });

    it('restores a .hlbak in place, and hands a .zip to the import page', async () => {
        wrap(fail('damaged'));
        expect(screen.getByRole('heading', { name: 'Your tree data on this device is damaged' })).toBeInTheDocument();
        const input = document.querySelector('input[type="file"]') as HTMLInputElement;
        const zip = new File(['zip'], 'export.zip');
        fireEvent.change(input, { target: { files: [zip] } });
        await waitFor(() => expect(push).toHaveBeenCalledWith('/import-export?job=add'));
        expect(db.eraseLocalDatabase).toHaveBeenCalled();
        expect(db.recoverFromBackup).not.toHaveBeenCalled();
        const hlbak = new File(['x'], 'tree.hlbak');
        fireEvent.change(input, { target: { files: [hlbak] } });
        await waitFor(() => expect(db.recoverFromBackup).toHaveBeenCalledWith(hlbak));
    });

    it('erases nothing for a .zip without a tree in it', async () => {
        zipCheck.ok = false;
        wrap(fail('damaged'));
        const input = document.querySelector('input[type="file"]') as HTMLInputElement;
        fireEvent.change(input, { target: { files: [new File(['zip'], 'photos.zip')] } });
        expect(await screen.findByText(/isn’t an Heirloom backup/)).toBeInTheDocument();
        expect(db.eraseLocalDatabase).not.toHaveBeenCalled();
        expect(push).not.toHaveBeenCalled();
        zipCheck.ok = true;
    });

    it('puts the version, engine, stored engine, screen and message in the details', () => {
        const text = errorDetails(fail('damaged'), 'static');
        expect(text).toMatch(/\(static\)/);
        expect(text).toMatch(/Postgres 19/);
        expect(text).toMatch(/Stored PG_VERSION: 18/);
        expect(text).toMatch(/Screen: damaged/);
        expect(text).toMatch(/Error: boom/);
    });
});
