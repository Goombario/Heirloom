/** @vitest-environment happy-dom */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTranslations } from 'next-intl';

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null }) }));

import { LanguageProvider, useLanguage } from '@/app/components/LanguageProvider';

function Title() {
    const t = useTranslations('importExport');
    const { setLanguage } = useLanguage();
    return (
        <>
            <h1>{t('title')}</h1>
            <button onClick={() => setLanguage('ru')}>ru</button>
        </>
    );
}

// French and Russian messages load on demand instead of shipping with every
// page (#451): the page shows English until they arrive, then switches.
describe('LanguageProvider loads non-English messages on demand', () => {
    afterEach(() => localStorage.clear());

    it('shows English straight away', () => {
        render(<LanguageProvider><Title /></LanguageProvider>);
        expect(screen.getByRole('heading')).toHaveTextContent('Import and export');
    });

    it('switches to a saved language once its messages load', async () => {
        localStorage.setItem('language', 'fr');
        render(<LanguageProvider><Title /></LanguageProvider>);
        await waitFor(() => expect(screen.getByRole('heading')).toHaveTextContent('Import et export'));
    });

    it('loads a language chosen later', async () => {
        render(<LanguageProvider><Title /></LanguageProvider>);
        await act(async () => { screen.getByRole('button').click(); });
        await waitFor(() => expect(screen.getByRole('heading')).toHaveTextContent('Импорт и экспорт'));
    });
});
