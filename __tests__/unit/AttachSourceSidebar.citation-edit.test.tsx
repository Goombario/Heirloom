/** @vitest-environment happy-dom */

import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

const h = vi.hoisted(() => ({
    activeTreeId: 7,
    listForFact: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
    listSources: vi.fn(),
    listRecent: vi.fn(),
}));

vi.mock('@/lib/data', () => ({
    getDataClient: () => Promise.resolve({
        citations: {
            listForFact: h.listForFact,
            update: h.update,
            create: h.create,
            remove: vi.fn(),
        },
        sources: { list: h.listSources, listRecentlyCited: h.listRecent },
    }),
}));
vi.mock('@/app/contexts/TreeContext', () => ({
    useTree: () => ({ activeTreeId: h.activeTreeId }),
}));
vi.mock('@/app/components/useErrorToast', () => ({
    useErrorToast: () => ({ redirectIfUnauthorized: () => false }),
}));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/app/hooks/useFocusTrap', () => ({ useFocusTrap: () => ({ current: null }) }));
vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));

import AttachSourceSidebar from '@/app/components/AttachSourceSidebar';

const citation = {
    Id: 5,
    SourceId: 10,
    sourceTitle: 'Fictional civil register',
    sourceType: 'Vital',
    sourceRepo: 'Fictional archives',
    Page: 'p. 42',
    Quay: '3',
    DataText: 'Born at the family home',
    Url: 'https://records.example.org/entry/42',
};

function renderEditor(existingCitations?: typeof citation[]) {
    return render(
        <AttachSourceSidebar
            factTable="People"
            factId={7}
            factLabel="Birth"
            existingCitations={existingCitations}
            initialCitationId={5}
            onClose={() => {}}
        />,
    );
}

describe('AttachSourceSidebar citation editor', () => {
    beforeEach(() => {
        h.activeTreeId = 7;
        h.listForFact.mockReset();
        h.update.mockReset();
        h.create.mockReset();
        h.listSources.mockReset();
        h.listForFact.mockResolvedValue([citation]);
        h.update.mockResolvedValue(citation);
        h.listSources.mockResolvedValue({ sources: [] });
        h.listRecent.mockReset();
        h.listRecent.mockResolvedValue([]);
    });

    it('names the drawer by its fact and opens a deep-linked citation in place, every field labelled (#800, #448)', async () => {
        render(<AttachSourceSidebar factTable="People" factId={7} factLabel="Birth" personName="Aster Arbor" existingCitations={[citation]} initialCitationId={5} onClose={() => {}} />);

        expect(await screen.findByRole('dialog', { name: 'Birth' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Fictional civil register' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'open_in_library' })).toHaveAttribute('href', expect.stringContaining('10'));
        expect(screen.getByLabelText('citation_detail')).toHaveValue('p. 42');
        expect(screen.getByRole('radiogroup', { name: 'field_certainty' })).toBeInTheDocument();
        expect(screen.getByLabelText('field_transcription')).toHaveValue('Born at the family home');
    });

    it('turns a picked source into the New citation form, every field labelled (#800, #448)', async () => {
        const user = userEvent.setup();
        h.listSources.mockResolvedValue({ sources: [{ Id: 10, Title: 'Fictional register', Type: 'Vital', Author: null, RepositoryName: null }] });
        render(<AttachSourceSidebar factTable="People" factId={7} factLabel="Birth" initialView="add" onClose={() => {}} />);

        expect(screen.getByRole('dialog', { name: 'Birth' })).toBeInTheDocument();
        await user.click(await screen.findByRole('button', { name: /Fictional register/ }));
        expect(screen.getByRole('heading', { name: 'new_citation' })).toBeInTheDocument();
        expect(screen.queryByPlaceholderText('find_in_library')).not.toBeInTheDocument();
        expect(screen.getByLabelText('citation_detail')).toHaveAttribute('placeholder', 'ph_page_optional');
        expect(screen.getByRole('radiogroup', { name: 'field_certainty' })).toBeInTheDocument();
        expect(screen.getByLabelText('field_transcription')).toBeInTheDocument();
    });

    it('hydrates a deep-linked citation and preserves its values on save', async () => {
        const user = userEvent.setup();
        const onClose = vi.fn();
        render(
            <AttachSourceSidebar
                factTable="People"
                factId={7}
                factLabel="Birth"
                existingCitations={[citation]}
                initialCitationId={5}
                onClose={onClose}
            />,
        );

        const page = await screen.findByDisplayValue('p. 42');
        expect(screen.getByRole('radio', { name: 'certainty_3' })).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByDisplayValue('Born at the family home')).toBeInTheDocument();
        expect(screen.getByDisplayValue('https://records.example.org/entry/42')).toBeInTheDocument();

        await user.clear(page);
        await user.type(page, 'p. 43');
        await user.click(screen.getByRole('button', { name: 'save' }));

        await waitFor(() => expect(h.update).toHaveBeenCalledWith(
            5,
            { Page: 'p. 43', Quay: '3', DataText: 'Born at the family home', Url: 'https://records.example.org/entry/42' },
            7,
        ));
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    });

    it('clears a citation\'s record link', async () => {
        const user = userEvent.setup();
        renderEditor([citation]);

        await user.clear(await screen.findByLabelText('field_record_link'));
        await user.click(screen.getByRole('button', { name: 'save' }));

        await waitFor(() => expect(h.update).toHaveBeenCalledWith(
            5,
            { Page: 'p. 42', Quay: '3', DataText: 'Born at the family home', Url: null },
            7,
        ));
    });

    it('closes after attaching a source from an empty tag', async () => {
        const user = userEvent.setup();
        const onClose = vi.fn();
        h.listSources.mockResolvedValue({ sources: [{ Id: 10, Title: 'Fictional register', Type: 'Vital', Author: null, RepositoryName: null }] });
        h.create.mockResolvedValue({ Id: 11 });
        render(
            <AttachSourceSidebar
                factTable="People"
                factId={7}
                factLabel="Birth"
                initialView="add"
                onClose={onClose}
            />,
        );

        await user.click(await screen.findByRole('button', { name: /Fictional register/ }));
        await user.click(screen.getByRole('button', { name: 'add_link' }));
        await user.type(screen.getByLabelText('field_record_link'), 'https://records.example.org/entry/7');
        await user.click(screen.getByRole('button', { name: 'cite_this_source' }));

        await waitFor(() => expect(h.create).toHaveBeenCalledWith(
            { FactTable: 'People', FactId: 7, SourceId: 10, Page: null, Quay: null, DataText: null, Url: 'https://records.example.org/entry/7' },
            7,
        ));
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    });

    it('lists recently cited sources first, then the rest, until a search (#799)', async () => {
        const user = userEvent.setup();
        const census = { Id: 12, Title: '1901 Census, household 12', Type: 'Census', Author: null, RepositoryName: null };
        const register = { Id: 10, Title: 'Fictional register', Type: 'Vital', Author: null, RepositoryName: null };
        h.listSources.mockResolvedValue({ sources: [census, register] });
        h.listRecent.mockResolvedValue([census]);
        h.create.mockResolvedValue({ Id: 11 });
        render(<AttachSourceSidebar factTable="PersonBirth" factId={7} factLabel="Birth" initialView="add" onClose={() => {}} />);

        const recent = await screen.findByRole('group', { name: 'recently_cited' });
        expect(recent).toHaveTextContent('1901 Census, household 12');
        expect(screen.queryByRole('group', { name: 'all_sources' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'show_every_source' }));
        const all = screen.getByRole('group', { name: 'all_sources' });
        expect(all).toHaveTextContent('Fictional register');
        expect(all).not.toHaveTextContent('1901 Census');

        await user.click(screen.getByRole('button', { name: /1901 Census/ }));
        await user.click(screen.getByRole('button', { name: 'cite_this_source' }));
        await waitFor(() => expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ FactTable: 'PersonBirth', SourceId: 12 }), 7));
    });

    it('still lists every source when the recent lookup fails', async () => {
        h.listSources.mockResolvedValue({ sources: [{ Id: 10, Title: 'Fictional register', Type: 'Vital', Author: null, RepositoryName: null }] });
        h.listRecent.mockRejectedValue(new Error('offline'));
        render(<AttachSourceSidebar factTable="PersonBirth" factId={7} factLabel="Birth" initialView="add" onClose={() => {}} />);
        expect(await screen.findByRole('button', { name: /Fictional register/ })).toBeInTheDocument();
        expect(screen.queryByRole('group', { name: 'recently_cited' })).not.toBeInTheDocument();
    });

    it('hydrates after async refresh without overwriting an edit on a later refresh', async () => {
        const user = userEvent.setup();
        let resolveRows!: (rows: typeof citation[]) => void;
        h.listForFact.mockImplementationOnce(() => new Promise(resolve => { resolveRows = resolve; }));
        const view = renderEditor();

        expect(screen.queryByDisplayValue('p. 42')).not.toBeInTheDocument();
        await waitFor(() => expect(h.listForFact).toHaveBeenCalled());
        resolveRows([citation]);
        const page = await screen.findByDisplayValue('p. 42');

        await user.clear(page);
        await user.type(page, 'p. 99');

        h.activeTreeId = 8;
        view.rerender(
            <AttachSourceSidebar
                factTable="People"
                factId={7}
                factLabel="Birth"
                initialCitationId={5}
                onClose={() => {}}
            />,
        );

        await waitFor(() => expect(h.listForFact).toHaveBeenCalledWith('People', 7, 8));
        expect(screen.getByDisplayValue('p. 99')).toBeInTheDocument();
    });
});

describe('AttachSourceSidebar one-page layout (#448)', () => {
    const second = { ...citation, Id: 6, SourceId: 11, sourceTitle: 'Fictional parish register', Quay: '1', Url: null, DataText: null };

    beforeEach(() => {
        h.activeTreeId = 7;
        h.listForFact.mockReset();
        h.listForFact.mockResolvedValue([citation, second]);
        h.listSources.mockReset();
        h.listSources.mockResolvedValue({ sources: [] });
        h.listRecent.mockReset();
        h.listRecent.mockResolvedValue([]);
    });

    it('lists the citations in footnote order with their page numbers, certainty as a word and the record link', async () => {
        render(
            <AttachSourceSidebar factTable="People" factId={7} factLabel="Birth" factDate="Feb 15, 1889" factDetail="Lumen"
                existingCitations={[citation, second]} sourceNumbers={new Map([[10, 4], [11, 2]])} onClose={() => {}} />,
        );
        const rows = await screen.findAllByRole('listitem');
        expect(rows.map(r => r.textContent)).toEqual([
            expect.stringMatching(/^2Fictional parish register.*certainty_short_1/),
            expect.stringMatching(/^4Fictional civil register.*certainty_short_3.*open_record/),
        ]);
        expect(screen.getByText('Feb 15, 1889')).toHaveClass('date-mono');
        expect(screen.getByRole('link', { name: /open_record/ })).toHaveAttribute('href', citation.Url);
    });

    it('opens a citation in place when its row is clicked, and Cancel folds it back', async () => {
        const user = userEvent.setup();
        render(<AttachSourceSidebar factTable="People" factId={7} factLabel="Birth" existingCitations={[citation, second]} onClose={() => {}} />);

        await user.click(await screen.findByRole('button', { name: 'Fictional parish register' }));
        expect(screen.getByLabelText('citation_detail')).toHaveValue('p. 42');
        expect(screen.getByRole('radio', { name: 'certainty_1' })).toHaveAttribute('aria-checked', 'true');
        // The other citation stays a row, and the add panel stays below.
        expect(screen.getByRole('button', { name: 'Fictional civil register' })).toBeInTheDocument();
        expect(screen.getByPlaceholderText('find_in_library')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'cancel' }));
        expect(screen.queryByLabelText('citation_detail')).not.toBeInTheDocument();
    });

    it('shrinks Cited here to its chips while a citation is being added', async () => {
        const user = userEvent.setup();
        h.listSources.mockResolvedValue({ sources: [{ Id: 12, Title: 'Fictional census', Type: 'Census', Author: null, RepositoryName: null }] });
        render(<AttachSourceSidebar factTable="People" factId={7} factLabel="Birth" existingCitations={[citation, second]} onClose={() => {}} />);

        await user.click(await screen.findByRole('button', { name: /Fictional census/ }));
        expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
        expect(screen.getByText('Fictional civil register, Fictional parish register')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'change_source' }));
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    it('lists only the recent sources until all are asked for, then a type menu (#448)', async () => {
        const user = userEvent.setup();
        const many = Array.from({ length: 9 }, (_, i) => ({ Id: 100 + i, Title: `Fictional source ${i}`, Type: 'Other', Author: null, RepositoryName: null }));
        h.listSources.mockResolvedValue({ sources: many });
        h.listRecent.mockResolvedValue([many[0]]);
        render(<AttachSourceSidebar factTable="People" factId={7} factLabel="Birth" onClose={() => {}} />);

        await screen.findByRole('group', { name: 'recently_cited' });
        expect(screen.queryByRole('button', { name: /Fictional source 8/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'show_every_source' }));
        expect(screen.getByRole('button', { name: /Fictional source 8/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /filter_type/ })).toBeInTheDocument();
    });
});
