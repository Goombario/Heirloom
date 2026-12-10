'use client';

import { intentProps } from '@/app/components/intent';
import { prefetchSource } from '@/app/library/sourceCache';
import { useState, useEffect, useCallback, useId, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { CitationFileField } from '@/app/components/citations/CitationFileField';
import { useTree } from '@/app/contexts/TreeContext';
import { getDataClient } from '@/lib/data';
import type { FactTableValue } from '@/lib/db/fact-tables';
import { errorToastKey } from '@/lib/utils/data-error';
import { useErrorToast } from '@/app/components/useErrorToast';
import { SourceFields, SourceFormState, emptySourceForm } from '@/app/components/SourceFields';
import { Button, Card, Select, ScrollArea, citeClass, fieldClass, cx } from '@/app/components/ui';
import { isQuayValue } from '@/lib/citations/quay';
import { CertaintySegments } from '@/app/components/citations/CertaintySegments';
import { CitationLink } from '@/app/components/citations/CitationLink';
import type { SourceNumbers } from '@/app/components/citations/factDescriptors';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { useFocusTrap } from '@/app/hooks/useFocusTrap';
import { SearchRecordsPanel } from '@/app/components/research/SearchRecordsPanel';
import type { ResearchSubject } from '@/lib/research/subject';
import type { FactKind } from '@/lib/research/fact-query';
import { prefillType } from '@/lib/research/links';
import type { SiteDefinition } from '@/lib/research/site';
import { librarySourceHref } from '@/app/library/links';
import { SOURCE_TYPES, SourceTypeIcon, sourceTypeLabel as typeLabelOf } from '@/app/library/sourceTypes';
import { ChevronLeft, ChevronRight, Globe, LinkIcon, Plus, Search, X } from '@/lib/icons';
import GuardedLink from '@/app/components/GuardedLink';

interface Source {
    Id: number;
    Title: string | null;
    Type: string | null;
    Author: string | null;
    RepositoryName: string | null;
}

export interface PendingCitation {
    factTable: string;
    factLabel: string;
    page: string | null;
    /** GEDCOM QUAY certainty ('0'–'3') and DATA.TEXT transcription, both optional. */
    quay?: string | null;
    dataText?: string | null;
    /** The link to the record (`Citation.Url`, ADR 0025), optional. */
    url?: string | null;
    // Either an existing source...
    sourceId?: number;
    sourceTitle?: string | null;
    // ...or a new source to create at flush time:
    newSource?: {
        Title: string;
        Type: string;
        Author: string | null;
        RepositoryName: string | null;
        CallNumber: string | null;
        Text: string | null;
        PublicationInfo: string | null;
        Contents: string | null;
    };
}

/** A citation offered to copy (#34): picking it prefills the source and its detail. */
export interface CitationPick {
    key: string;
    sourceId: number;
    sourceTitle: string | null;
    sourceType: string | null;
    sourceRepo: string | null;
    page: string | null;
    quay: string | null;
    dataText: string | null;
    url: string | null;
    /** Whose citation it is ("Hazel Arbor"), shown before the detail. */
    context: string | null;
}

export interface CitationPickGroup {
    id: string;
    label: string;
    picks: CitationPick[];
}

interface ExistingCitation {
    Id: number;
    SourceId: number;
    sourceTitle?: string | null;
    sourceType?: string | null;
    sourceRepo?: string | null;
    Page?: string | null;
    Quay?: string | null;
    DataText?: string | null;
    Url?: string | null;
}

interface AttachSourceSidebarProps {
    factTable: string;
    /** Pass `null` in new-entity flows where the row hasn't been persisted yet. */
    factId: number | null;
    factLabel: string;
    /** The fact's formatted date, shown in mono amber under the fact name in the header. */
    factDate?: string;
    /** The rest of the fact's value (its place), after the date. */
    factDetail?: string;
    personName?: string;
    /** The page's footnote numbers, so each citation carries its chip's number. */
    sourceNumbers?: SourceNumbers;
    onClose: () => void;
    /** Called after a citation is successfully POSTed. Used in edit flows to refetch. */
    onAttached?: () => void;
    /** When provided, the sidebar queues the citation locally instead of POSTing. Used in new-entity flows. */
    onPending?: (pending: PendingCitation) => void;
    /** Citations already attached to this fact — seeds the Attached list before the self-fetch resolves. */
    existingCitations?: ExistingCitation[];
    /** Initial workspace state for direct add/edit entry points. */
    initialView?: 'attached' | 'add' | 'editor' | 'search';
    initialCitationId?: number | null;
    /** Citation removal requires owner/edit; contributors may still add and edit evidence. */
    canDetach?: boolean;
    /** The person and fact behind the Search records tab (#1028); without it the tab is hidden. */
    research?: ResearchSubject | null;
    /** False for a viewer, who gets only the Search records tab, without its outcome buttons. */
    canCite?: boolean;
    /**
     * Citations to copy, listed first under Add source (#34): picking one selects its
     * source and prefills the detail, certainty, transcription and link, all still
     * editable. Saving writes a new citation as usual.
     */
    citationPicks?: CitationPickGroup[];
}

/** How many recently cited sources the add panel lists before "Show all". */
const RECENT_PREVIEW = 3;

type TypeFilter = 'All' | (typeof SOURCE_TYPES)[number];

/** The sidebar's pages: the one-page list (#448), a new source, and Search records. */
type SidebarView = 'main' | 'create' | 'search';


const FIELD_LABEL = 'block text-xs font-semibold uppercase tracking-[0.08em] text-text-muted mb-1.5';
const TEXT_LINK = 'inline-flex items-center gap-1.5 p-0 border-0 bg-transparent text-sm text-link hover:underline cursor-pointer focus-ring rounded-sm pointer-coarse:min-h-11';
/** A citation's number, drawn like the chip on the page; not a control here. */
const NUMBER_CHIP = cx(citeClass(), 'shrink-0 ml-0 align-middle cursor-[inherit] hover:opacity-100 active:translate-y-0 active:shadow-[0_1px_0_var(--color-evidence-border)]');

/** A white panel on the sidebar's parchment column. */
function Panel({ className, children }: { className?: string; children: ReactNode }) {
    return <Card pad={false} className={cx('overflow-hidden shadow-none', className)}>{children}</Card>;
}

/** The Library table's type tile (#765): a muted square with the type's glyph. */
function TypeTile({ type, size = 30 }: { type: string | null; size?: number }) {
    return (
        <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-md bg-card-alt text-text-muted" style={{ width: size, height: size }}>
            <SourceTypeIcon sourceType={type} size={16} strokeWidth={1.5} />
        </span>
    );
}

/**
 * The citation sidebar for one fact (#448, option B): a navy record header, then on
 * parchment the fact's citations ("Cited here", each opening its editor in place) and
 * an "Add a source" panel whose pick turns into the new citation form. New source and
 * Search records open from links in that panel, with a way back. No tab rows.
 */
export default function AttachSourceSidebar({
    factTable, factId, factLabel, factDate, factDetail, personName, sourceNumbers, onClose, onAttached, onPending, existingCitations,
    initialView, initialCitationId, canDetach = true, research = null, canCite = true, citationPicks,
}: AttachSourceSidebarProps) {
    const t = useTranslations('library');
    const tr = useTranslations('research');
    const tc = useTranslations('common');
    const sourceTypeLabel = (type: string | null) => typeLabelOf(type, t);
    const { activeTreeId } = useTree();
    const isMobile = useIsMobile();
    const { redirectIfUnauthorized } = useErrorToast();
    const isPending = onPending != null;
    const [error, setError] = useState<string | null>(null);
    const trapRef = useFocusTrap<HTMLDivElement>();
    // Field ids, so each visible label names its control (#800, EV-8).
    const fieldId = useId();

    // A viewer can only search, so the sidebar opens on (and stays on) Search records.
    // Pending (new-entity) flows have no persisted citations and no Search records.
    const [view, setView] = useState<SidebarView>(
        !canCite ? 'search' : (initialView === 'search' && research && !isPending && !initialCitationId) ? 'search' : 'main',
    );
    const [editingId, setEditingId] = useState<number | null>(initialCitationId ?? null);
    const [citations, setCitations] = useState<ExistingCitation[]>(existingCitations ?? []);

    const [q, setQ] = useState('');
    const [typeFilter, setTypeFilter] = useState<TypeFilter>('All');
    const [showAllSources, setShowAllSources] = useState(false);
    const [sources, setSources] = useState<Source[]>([]);
    // The tree's most recently cited sources, listed first until a search (#799).
    const [recentSources, setRecentSources] = useState<Source[]>([]);
    const [selected, setSelected] = useState<Source | null>(null);
    const [page, setPage] = useState('');
    const [quay, setQuay] = useState('');
    const [dataText, setDataText] = useState('');
    const [url, setUrl] = useState('');
    const [showLink, setShowLink] = useState(false);
    const [attaching, setAttaching] = useState(false);
    const [visible, setVisible] = useState(false);

    // New source form state (full set of source fields per design doc §6.6)
    const [newSource, setNewSource] = useState<SourceFormState>(emptySourceForm);
    const [creating, setCreating] = useState(false);
    // "Found it, cite it" (#1029): the site the new source is being cited from, and the sites already cited.
    const [citeSite, setCiteSite] = useState<{ site: SiteDefinition; kind: FactKind } | null>(null);
    const [cited, setCited] = useState<ReadonlySet<string>>(() => new Set());

    // Editor state (edit an already-attached citation in place)
    const [editPage, setEditPage] = useState('');
    const [editQuay, setEditQuay] = useState('');
    const [editDataText, setEditDataText] = useState('');
    const [editUrl, setEditUrl] = useState('');
    const [editShowLink, setEditShowLink] = useState(false);
    const [savingEdit, setSavingEdit] = useState(false);
    const initialCitationHydrated = useRef<number | null>(null);
    const editorRef = useRef<HTMLLIElement>(null);

    function showMutationError(errorValue: unknown, fallback: string) {
        if (redirectIfUnauthorized(errorValue)) return;
        const key = errorToastKey(errorValue);
        setError(key === 'error_generic' ? fallback : tc(key));
    }

    useEffect(() => {
        requestAnimationFrame(() => setVisible(true));
    }, []);

    const refreshCitations = useCallback(async () => {
        if (isPending || factId == null) return;
        try {
            const client = await getDataClient();
            const rows = await client.citations.listForFact(factTable as FactTableValue, factId, activeTreeId);
            setCitations(rows.map(r => ({
                Id: r.Id, SourceId: r.SourceId, sourceTitle: r.sourceTitle, sourceType: r.sourceType,
                sourceRepo: r.sourceRepo, Page: r.Page, Quay: r.Quay, DataText: r.DataText, Url: r.Url,
            })));
        } catch (e) {
            console.error('Failed to load citations', e);
        }
    }, [isPending, factId, factTable, activeTreeId]);

    useEffect(() => { refreshCitations(); }, [refreshCitations]);

    // Preview-to-editor entry starts with only the citation id. Hydrate the
    // editor once the matching citation is available, whether it was seeded
    // in existingCitations or arrived through the async refresh. The ref keeps
    // a refresh from overwriting edits the user has already started making.
    useEffect(() => {
        if (initialCitationId == null || editingId !== initialCitationId) return;
        if (initialCitationHydrated.current === initialCitationId) return;
        const citation = citations.find(c => c.Id === initialCitationId);
        if (!citation) return;

        setEditPage(citation.Page ?? '');
        setEditQuay(citation.Quay ?? '');
        setEditDataText(citation.DataText ?? '');
        setEditUrl(citation.Url ?? '');
        setEditShowLink(!!citation.Url);
        initialCitationHydrated.current = initialCitationId;
        // A deep link opens on that citation: bring its editor into view.
        requestAnimationFrame(() => editorRef.current?.scrollIntoView?.({ block: 'nearest' }));
    }, [citations, editingId, initialCitationId]);

    const fetchSources = useCallback(async () => {
        try {
            const client = await getDataClient();
            if (q) {
                setSources(await client.sources.search(q, activeTreeId));
            } else {
                // The recent group is a shortcut: failing it mustn't empty the list.
                const [{ sources }, recent] = await Promise.all([
                    client.sources.list({ treeId: activeTreeId }),
                    client.sources.listRecentlyCited(activeTreeId).catch(() => [] as Source[]),
                ]);
                setSources(sources);
                setRecentSources(recent);
            }
        } catch (err) {
            console.error('Failed to load sources', err);
        }
    }, [q, activeTreeId]);

    useEffect(() => {
        const timer = setTimeout(fetchSources, 200);
        return () => clearTimeout(timer);
    }, [fetchSources]);

    const byType = (list: Source[]) => typeFilter === 'All' ? list : list.filter(s => s.Type === typeFilter);
    // A short recent group keeps New source and Search records in view; "Show all" lists the rest.
    const recent = q ? [] : byType(recentSources).slice(0, showAllSources ? undefined : RECENT_PREVIEW);
    const recentIds = new Set(recent.map(s => s.Id));
    const rest = byType(sources).filter(s => !recentIds.has(s.Id));
    // Before a search the panel stays short: the recent group, then "Show all" for the rest.
    const listingAll = q !== '' || showAllSources || recent.length === 0;
    const others = listingAll ? rest : [];
    const hiddenCount = rest.length - others.length;
    const showTypeMenu = q !== '' || showAllSources;

    function resetAddForm() {
        setSelected(null); setPage(''); setQuay(''); setDataText(''); setUrl(''); setShowLink(false);
        setNewSource(emptySourceForm);
    }

    // Found it, cite it: the New source page, prefilled with only what the
    // site settles, and the site's repository as the picker's Automatic choice.
    function startCite(site: SiteDefinition, kind: FactKind) {
        resetAddForm();
        setCiteSite({ site, kind });
        setNewSource({
            ...emptySourceForm,
            Title: site.prefill?.title?.[kind] ?? '',
            Type: prefillType(site, kind) ?? emptySourceForm.Type,
            RepositoryName: site.repository.name,
        });
        setError(null);
        setView('create');
    }

    function leaveCite() {
        setCiteSite(null);
        resetAddForm();
    }

    function openNewSource() {
        resetAddForm();
        setEditingId(null);
        setError(null);
        setView('create');
    }

    function backToList() {
        if (citeSite) leaveCite();
        setError(null);
        setView('main');
    }

    // A citation is saved. From a site search, go back to the search with that
    // site marked Cited; otherwise this was a one-shot action, so close.
    function afterAttach() {
        resetAddForm();
        if (citeSite) {
            setCited(prev => new Set(prev).add(citeSite.site.id));
            setCiteSite(null);
            setView('search');
        } else {
            handleClose();
        }
    }

    async function handleAttach() {
        if (!selected) return;
        setAttaching(true);
        setError(null);
        try {
            if (isPending) {
                onPending!({
                    factTable,
                    factLabel,
                    page: page || null,
                    quay: quay || null,
                    dataText: dataText || null,
                    url: url || null,
                    sourceId: selected.Id,
                    sourceTitle: selected.Title,
                });
                handleClose();
                return;
            }
            if (factId == null) return;
            const client = await getDataClient();
            await client.citations.create({ FactTable: factTable as FactTableValue, FactId: factId, SourceId: selected.Id, Page: page || null, Quay: quay || null, DataText: dataText || null, Url: url || null }, activeTreeId);
            onAttached?.();
            await refreshCitations();
            // Adding evidence from an empty cite tag is a one-shot action. The
            // caller owns the tag and should close this workspace once the link
            // has been persisted.
            afterAttach();
        } catch (e) {
            showMutationError(e, t('attach_failed'));
        } finally {
            setAttaching(false);
        }
    }

    async function handleCreate() {
        if (!newSource.Title.trim()) return;
        setCreating(true);
        setError(null);
        const sourcePayload = {
            Title: newSource.Title.trim(),
            Type: newSource.Type,
            Author: newSource.Author || null,
            RepositoryName: newSource.RepositoryName || null,
            CallNumber: newSource.CallNumber || null,
            Text: newSource.Text || null,
            PublicationInfo: newSource.PublicationInfo || null,
            Contents: newSource.Contents || null,
        };
        try {
            if (isPending) {
                onPending!({
                    factTable,
                    factLabel,
                    page: page || null,
                    quay: quay || null,
                    dataText: dataText || null,
                    url: url || null,
                    newSource: sourcePayload,
                });
                handleClose();
                return;
            }
            if (factId == null) return;
            let created;
            try {
                const client = await getDataClient();
                created = await client.sources.create(sourcePayload, activeTreeId);
            } catch (e) {
                showMutationError(e, t('create_failed'));
                return; // source creation failed → stop, sidebar stays open (finally resets creating)
            }
            try {
                const client = await getDataClient();
                await client.citations.create({ FactTable: factTable as FactTableValue, FactId: factId, SourceId: created.Id, Page: page || null, Quay: quay || null, DataText: dataText || null, Url: url || null }, activeTreeId);
                onAttached?.();
                await refreshCitations();
                afterAttach();
            } catch (e) {
                // INTENTIONAL: source created but link failed → inform, refresh, leave open (orphan warned)
                showMutationError(e, t('attach_failed_after_create'));
                onAttached?.();
                return;
            }
        } finally {
            setCreating(false);
        }
    }

    function openEditor(c: ExistingCitation) {
        setEditingId(c.Id);
        setEditPage(c.Page ?? '');
        setEditQuay(c.Quay ?? '');
        setEditDataText(c.DataText ?? '');
        setEditUrl(c.Url ?? '');
        setEditShowLink(!!c.Url);
        setError(null);
    }

    async function handleSaveEdit() {
        if (editingId == null) return;
        setSavingEdit(true);
        setError(null);
        try {
            const client = await getDataClient();
            await client.citations.update(editingId, { Page: editPage || null, Quay: editQuay || null, DataText: editDataText || null, Url: editUrl || null }, activeTreeId);
            onAttached?.();
            await refreshCitations();
            setEditingId(null);
            // Editing from a citation preview is also a one-shot flow, so close.
            handleClose();
        } catch (e) {
            showMutationError(e, t('attach_failed'));
        } finally {
            setSavingEdit(false);
        }
    }

    async function handleDetach(id: number) {
        setError(null);
        try {
            const client = await getDataClient();
            await client.citations.remove(id, activeTreeId);
            onAttached?.();
            await refreshCitations();
            setEditingId(null);
        } catch (e) {
            showMutationError(e, t('remove_failed'));
        }
    }

    const handleClose = useCallback(() => {
        setVisible(false);
        setTimeout(onClose, 280);
    }, [onClose]);

    // Escape closes the sidebar.
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === 'Escape') handleClose();
        }
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [handleClose]);

    const attachLabel = isPending ? t('queue_source') : t('cite_this_source');
    const createLabel = isPending ? t('queue_new_source') : t('create_attach');

    // Citations in footnote order, each with the number its chip shows on the page.
    // Without the page's numbers (or before a new source has one), count from 1.
    const numbersKnown = sourceNumbers != null && citations.every(c => sourceNumbers.has(c.SourceId));
    const numbered = numbersKnown
        ? [...citations].sort((a, b) => sourceNumbers.get(a.SourceId)! - sourceNumbers.get(b.SourceId)!).map(c => ({ c, n: sourceNumbers.get(c.SourceId)! }))
        : citations.map((c, i) => ({ c, n: i + 1 }));
    const adding = selected != null || view === 'create';

    function sourceLine(...parts: (string | null | undefined)[]) {
        return parts.filter(Boolean).join(' · ');
    }

    function certainty(value?: string | null) {
        if (!value || !isQuayValue(value)) return null;
        return (
            <span className="inline-flex items-center gap-1.5 text-meta font-medium text-text-secondary">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                {t(`certainty_short_${value}`)}
            </span>
        );
    }

    const linkField = (id: string, value: string, onChange: (v: string) => void, autoFocus: boolean) => (
        <div>
            <label htmlFor={id} className={FIELD_LABEL}>{t('field_record_link')}</label>
            <input
                id={id}
                type="url"
                inputMode="url"
                autoComplete="off"
                autoFocus={autoFocus}
                value={value}
                onChange={e => onChange(e.target.value)}
                className={fieldClass()}
                placeholder={t('ph_record_link')}
            />
        </div>
    );

    // Citation detail, certainty and transcription: the evidence fields every form shares.
    function evidenceFields(prefix: string, values: { page: string; quay: string; dataText: string }, set: {
        page: (v: string) => void; quay: (v: string) => void; dataText: (v: string) => void;
    }) {
        return (
            <>
                <div>
                    <label htmlFor={`${fieldId}-${prefix}-page`} className={FIELD_LABEL}>{t('citation_detail')}</label>
                    <input
                        id={`${fieldId}-${prefix}-page`}
                        type="text"
                        value={values.page}
                        onChange={e => set.page(e.target.value)}
                        className={fieldClass()}
                        placeholder={t('ph_page_optional')}
                    />
                </div>
                <div>
                    <div id={`${fieldId}-${prefix}-certainty`} className={FIELD_LABEL}>{t('field_certainty')}</div>
                    <CertaintySegments value={values.quay} onChange={set.quay} idPrefix={`${fieldId}-${prefix}`} labelledBy={`${fieldId}-${prefix}-certainty`} neutral />
                </div>
                <div>
                    <label htmlFor={`${fieldId}-${prefix}-transcription`} className={FIELD_LABEL}>{t('field_transcription')}</label>
                    <textarea
                        id={`${fieldId}-${prefix}-transcription`}
                        value={values.dataText}
                        onChange={e => set.dataText(e.target.value)}
                        rows={3}
                        className={cx(fieldClass(), 'serif italic resize-y')}
                        placeholder={t('ph_transcription')}
                    />
                </div>
            </>
        );
    }

    // A section of the column: its eyebrow, then its panel.
    // A plain function, not a component: a component declared here would remount its
    // fields on every render and drop the caret.
    function section(label: ReactNode, labelId: string, children: ReactNode) {
        return (
            <section className="grid gap-2" aria-labelledby={labelId}>
                <h3 id={labelId} className="eyebrow m-0">{label}</h3>
                {children}
            </section>
        );
    }

    // ---- Cited here ----
    function renderCitedRow({ c, n }: { c: ExistingCitation; n: number }) {
        const title = c.sourceTitle ?? t('untitled_source');
        if (c.Id === editingId) {
            return (
                <li key={c.Id} ref={editorRef} className="border-b border-border last:border-b-0 shadow-[inset_3px_0_0_var(--color-hero-bg)]">
                    <div className="flex items-start gap-3 px-4 pt-3.5 pb-2.5">
                        <span aria-hidden="true" className={NUMBER_CHIP}>{n}</span>
                        <div className="min-w-0 flex-1 grid gap-1">
                            <h4 className="serif text-md leading-snug font-semibold text-text m-0">{title}</h4>
                            <div className="text-meta text-text-muted">
                                {sourceLine(sourceTypeLabel(c.sourceType ?? null), c.sourceRepo)}
                                {(c.sourceType || c.sourceRepo) && ' · '}
                                <GuardedLink href={librarySourceHref(c.SourceId)} {...intentProps(() => prefetchSource(c.SourceId, activeTreeId))} className="text-link hover:underline">{t('open_in_library')}</GuardedLink>
                            </div>
                        </div>
                    </div>
                    <div className="grid gap-3 pl-[46px] pr-4 pb-4 pt-1">
                        {evidenceFields('edit', { page: editPage, quay: editQuay, dataText: editDataText }, { page: setEditPage, quay: setEditQuay, dataText: setEditDataText })}
                        {editShowLink && linkField(`${fieldId}-edit-record-link`, editUrl, setEditUrl, !c.Url)}
                        {/* The citation's own file (#47): attached and removed at once, not on Save. */}
                        <CitationFileField
                            citationId={c.Id}
                            treeId={activeTreeId}
                            page={editPage}
                            canEdit
                            targetName={title}
                            hideEmptyLabel
                            leading={!editShowLink && (
                                <Button variant="outline" size="sm" icon={<LinkIcon size={14} aria-hidden="true" />} onClick={() => setEditShowLink(true)}>
                                    {t('add_link')}
                                </Button>
                            )}
                        />
                        <div className="flex items-center justify-between gap-2 pt-1">
                            {canDetach ? (
                                <Button
                                    variant="outline"
                                    onClick={() => handleDetach(c.Id)}
                                    className="border-error/40 text-error"
                                >
                                    {t('detach')}
                                </Button>
                            ) : <span />}
                            <div className="flex gap-2">
                                <Button variant="outline" onClick={() => setEditingId(null)}>{t('cancel')}</Button>
                                <Button variant="primary" onClick={handleSaveEdit} disabled={savingEdit}>
                                    {savingEdit ? t('saving') : t('save')}
                                </Button>
                            </div>
                        </div>
                    </div>
                </li>
            );
        }
        return (
            <li key={c.Id} className="relative border-b border-border last:border-b-0 hover:bg-hover-surface">
                <div className="flex items-start gap-3 px-4 py-3.5">
                    <span aria-hidden="true" className={NUMBER_CHIP}>{n}</span>
                    <div className="min-w-0 flex-1 grid gap-1">
                        {/* The title is the row's control; its ::after stretches over the whole row. */}
                        <button
                            type="button"
                            aria-expanded={false}
                            onClick={() => openEditor(c)}
                            className="serif text-md leading-snug font-semibold text-text text-left p-0 border-0 bg-transparent cursor-pointer focus-ring rounded-sm after:absolute after:inset-0 after:content-['']"
                        >
                            {title}
                        </button>
                        <div className="text-meta text-text-muted">{sourceLine(sourceTypeLabel(c.sourceType ?? null), c.sourceRepo, c.Page)}</div>
                        {(isQuayValue(c.Quay ?? '') || c.Url) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                {certainty(c.Quay)}
                                {/* Above the row's stretched button, so the link stays its own target. */}
                                {c.Url && <CitationLink url={c.Url} label={t('open_record')} className="relative z-[1]" />}
                            </div>
                        )}
                        {c.DataText && (
                            <blockquote className="serif text-sm italic leading-relaxed text-text-secondary border-0 border-l-2 border-solid border-evidence-border bg-card-alt m-0 mt-0.5 py-1.5 px-2.5 line-clamp-3">
                                {c.DataText}
                            </blockquote>
                        )}
                    </div>
                    <ChevronRight size={16} aria-hidden="true" className="shrink-0 self-center text-text-muted" />
                </div>
            </li>
        );
    }

    function renderCitedHere() {
        if (isPending || numbered.length === 0) return null;
        const label = t('cited_here', { count: numbered.length });
        if (adding) {
            // While a citation is being added, the list shrinks to its chips.
            return (
                section(label, `${fieldId}-cited`, <>
                    <Panel className="flex items-center gap-1.5 px-3.5 py-2.5">
                        {numbered.map(({ c, n }) => <span key={c.Id} aria-hidden="true" className={NUMBER_CHIP}>{n}</span>)}
                        <span className="ml-1.5 min-w-0 truncate text-meta text-text-muted">
                            {numbered.map(({ c }) => c.sourceTitle ?? t('untitled_source')).join(', ')}
                        </span>
                    </Panel>
                </>)
            );
        }
        return (
            section(label, `${fieldId}-cited`, <>
                <Panel>
                    <ul className="list-none m-0 p-0">
                        {numbered.map(renderCitedRow)}
                    </ul>
                </Panel>
            </>)
        );
    }

    // ---- Add a source ----
    // A citation to copy: its source, with the form prefilled from it (#34).
    function choosePick(pick: CitationPick) {
        setEditingId(null);
        setSelected({ Id: pick.sourceId, Title: pick.sourceTitle, Type: pick.sourceType, Author: null, RepositoryName: pick.sourceRepo });
        setPage(pick.page ?? '');
        setQuay(pick.quay ?? '');
        setDataText(pick.dataText ?? '');
        setUrl(pick.url ?? '');
        setShowLink(!!pick.url);
    }

    function chooseSource(s: Source) {
        setEditingId(null);
        setSelected(s);
    }

    const ROW = 'flex w-full items-center gap-3 text-left px-3.5 py-2.5 min-h-[52px] border-0 border-b border-solid border-border bg-transparent cursor-pointer hover:bg-hover-surface focus-ring-inset';

    function renderPickOption(pick: CitationPick) {
        return (
            <button key={pick.key} type="button" aria-pressed={false} onClick={() => choosePick(pick)} className={ROW}>
                <TypeTile type={pick.sourceType} />
                <span className="min-w-0 flex-1 grid gap-0.5">
                    <span className="truncate text-base font-medium text-text">{pick.sourceTitle ?? t('untitled_source')}</span>
                    <span className="truncate text-meta text-text-muted">{sourceLine(pick.context, pick.page) || sourceTypeLabel(pick.sourceType)}</span>
                </span>
            </button>
        );
    }

    function renderSourceOption(s: Source) {
        return (
            <button key={s.Id} type="button" aria-pressed={false} onClick={() => chooseSource(s)} className={ROW}>
                <TypeTile type={s.Type} />
                <span className="min-w-0 flex-1 grid gap-0.5">
                    <span className="truncate text-base font-medium text-text">{s.Title ?? t('untitled_source')}</span>
                    <span className="truncate text-meta text-text-muted">{sourceLine(sourceTypeLabel(s.Type), s.Author, s.RepositoryName)}</span>
                </span>
            </button>
        );
    }

    const pickGroups = !q ? (citationPicks ?? []).filter(g => g.picks.length > 0) : [];

    function renderAddPanel() {
        const typeOptions: TypeFilter[] = ['All', ...SOURCE_TYPES];
        return (
            section(t('add_a_source'), `${fieldId}-add`, <>
                <Panel>
                    <div className="flex items-center gap-2 p-3 border-0 border-b border-solid border-border">
                        <div className="relative min-w-0 flex-1">
                            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-[11px] top-1/2 -translate-y-1/2 text-text-muted" />
                            <input
                                type="search"
                                aria-label={t('find_in_library')}
                                placeholder={t('find_in_library')}
                                autoFocus={initialView === 'add' && !initialCitationId}
                                value={q}
                                onChange={e => setQ(e.target.value)}
                                className={cx(fieldClass(), 'pl-[34px]')}
                            />
                        </div>
                        {showTypeMenu && (
                            <Select<TypeFilter>
                                label={t('filter_type')}
                                ariaLabel={t('filter_type')}
                                valueLabel={typeFilter === 'All' ? t('filter_all_types') : sourceTypeLabel(typeFilter)}
                                options={typeOptions.map(f => ({ key: f, value: f, label: f === 'All' ? t('filter_all_types') : sourceTypeLabel(f) }))}
                                isSelected={v => v === typeFilter}
                                onSelect={setTypeFilter}
                                triggerClassName="min-h-9"
                                // The menu opens leftwards: the panel sits against the sidebar's right edge.
                                className="shrink-0 [&>div:last-child]:left-auto [&>div:last-child]:right-0"
                            />
                        )}
                    </div>
                    {pickGroups.map(g => (
                        <div key={g.id} role="group" aria-labelledby={`attach-pick-${g.id}`}>
                            <div id={`attach-pick-${g.id}`} className="eyebrow pt-3 pb-1 px-3.5">{g.label}</div>
                            {g.picks.map(renderPickOption)}
                        </div>
                    ))}
                    {recent.length === 0 && others.length === 0 ? (
                        <div className="text-sm text-text-muted py-5 px-4 text-center border-0 border-b border-solid border-border">
                            {t('no_sources_found')}
                        </div>
                    ) : (
                        <>
                            {recent.length > 0 && (
                                <div role="group" aria-labelledby="attach-recent-heading">
                                    <div id="attach-recent-heading" className="eyebrow pt-3 pb-1 px-3.5">{t('recently_cited')}</div>
                                    {recent.map(renderSourceOption)}
                                </div>
                            )}
                            {others.length > 0 && (
                                <div role={recent.length > 0 ? 'group' : undefined} aria-labelledby={recent.length > 0 ? 'attach-all-heading' : undefined}>
                                    {recent.length > 0 && (
                                        <div id="attach-all-heading" className="eyebrow pt-3 pb-1 px-3.5">{t('all_sources')}</div>
                                    )}
                                    {others.map(renderSourceOption)}
                                </div>
                            )}
                            {hiddenCount > 0 && (
                                <button type="button" onClick={() => setShowAllSources(true)} className={cx(ROW, 'min-h-11 justify-center text-sm text-link')}>
                                    {t('show_every_source', { count: byType(sources).length })}
                                </button>
                            )}
                        </>
                    )}
                    <div className="flex flex-wrap gap-x-4 gap-y-2 px-3.5 py-3">
                        <button type="button" onClick={openNewSource} className={TEXT_LINK}>
                            <Plus size={15} aria-hidden="true" />{t('new_source_link')}
                        </button>
                        {research && !isPending && (
                            <button type="button" onClick={() => { setEditingId(null); setView('search'); }} className={TEXT_LINK}>
                                <Globe size={15} aria-hidden="true" />{t('search_records_online')}
                            </button>
                        )}
                    </div>
                </Panel>
            </>)
        );
    }

    function renderNewCitation() {
        if (!selected) return null;
        return (
            section(t('new_citation'), `${fieldId}-new`, <>
                <Panel className="grid gap-3.5 p-4">
                    <div className="flex items-center gap-3 pb-3.5 border-0 border-b border-solid border-border">
                        <TypeTile type={selected.Type} size={36} />
                        <div className="min-w-0 flex-1">
                            <div className="serif text-md leading-snug font-semibold text-text">{selected.Title ?? t('untitled_source')}</div>
                            <div className="text-meta text-text-muted mt-0.5">{sourceLine(sourceTypeLabel(selected.Type), selected.RepositoryName)}</div>
                        </div>
                        <button type="button" onClick={resetAddForm} className={TEXT_LINK}>{t('change_source')}</button>
                    </div>
                    {evidenceFields('add', { page, quay, dataText }, { page: setPage, quay: setQuay, dataText: setDataText })}
                    {showLink ? linkField(`${fieldId}-record-link`, url, setUrl, !url) : (
                        <button type="button" onClick={() => setShowLink(true)} className={cx(TEXT_LINK, 'self-start text-text-secondary')}>
                            <Plus size={14} aria-hidden="true" />{t('add_link')}
                        </button>
                    )}
                </Panel>
            </>)
        );
    }

    function footer(primary: ReactNode) {
        return (
            <div className="flex items-center justify-end gap-2 px-4 py-3 border-0 border-t border-solid border-border bg-card shrink-0">
                <Button variant="outline" onClick={handleClose}>{t('cancel')}</Button>
                {primary}
            </div>
        );
    }

    function backLink(label: string, onClick: () => void) {
        return (
            <button type="button" onClick={onClick} className={cx(TEXT_LINK, 'self-start')}>
                <ChevronLeft size={15} aria-hidden="true" />{label}
            </button>
        );
    }

    function renderMain() {
        return (
            <>
                <ScrollArea className="flex-1 min-h-0 bg-column">
                    <div className="grid gap-4 p-4">
                        {renderCitedHere()}
                        {selected ? renderNewCitation() : renderAddPanel()}
                    </div>
                </ScrollArea>
                {selected && footer(
                    <Button variant="primary" onClick={handleAttach} disabled={attaching}>
                        {attaching ? t('attaching') : attachLabel}
                    </Button>,
                )}
            </>
        );
    }

    function renderCreate() {
        return (
            <>
                <ScrollArea className="flex-1 min-h-0 bg-column">
                    <div className="grid gap-4 p-4">
                        {citeSite
                            ? <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                                {backLink(tr('back_to_search'), () => { leaveCite(); setView('search'); })}
                                <span className="text-meta text-text-muted min-w-0 truncate">{tr('cite_from', { site: citeSite.site.name })}</span>
                            </div>
                            : backLink(t('back_to_sources'), backToList)}
                        {renderCitedHere()}
                        {section(t('new_source_link'), `${fieldId}-create`, <>
                            <Panel className="grid gap-3 p-4">
                                <SourceFields
                                    value={newSource}
                                    onChange={patch => setNewSource(prev => ({ ...prev, ...patch }))}
                                    idPrefix="attach-create"
                                    treeId={activeTreeId}
                                    compact
                                    automaticRepository={citeSite?.site.repository.name}
                                />
                            </Panel>
                        </>)}
                        {section(t('new_citation'), `${fieldId}-create-cite`, <>
                            <Panel className="grid gap-3.5 p-4">
                                {evidenceFields('create', { page, quay, dataText }, { page: setPage, quay: setQuay, dataText: setDataText })}
                                {showLink ? linkField(`${fieldId}-record-link`, url, setUrl, !url) : (
                                    <button type="button" onClick={() => setShowLink(true)} className={cx(TEXT_LINK, 'self-start text-text-secondary')}>
                                        <Plus size={14} aria-hidden="true" />{t('add_link')}
                                    </button>
                                )}
                            </Panel>
                        </>)}
                    </div>
                </ScrollArea>
                {footer(
                    <Button variant="primary" onClick={handleCreate} disabled={creating || !newSource.Title.trim()}>
                        {creating ? t('creating') : createLabel}
                    </Button>,
                )}
            </>
        );
    }

    const eyebrow = personName ? t('evidence_for_name', { name: personName }) : t('evidence_for');
    const factLine = factDate || factDetail;

    return (
        <>
            {/* Backdrop */}
            <div
                onClick={handleClose}
                className="bg-[rgba(0,0,0,0.35)]"
                style={{
                    position: 'fixed', inset: 0, zIndex: 49,
                    opacity: visible ? 1 : 0, transition: 'opacity 0.25s',
                }}
            />

            {/* Sidebar */}
            <div
                ref={trapRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby="attach-source-title"
                aria-describedby="attach-source-eyebrow"
                className="flex flex-col bg-column shadow-[-6px_0_28px_rgba(0,0,0,0.16)] outline-none"
                style={{
                    position: 'fixed', top: 0, right: 0, bottom: 0, left: isMobile ? 0 : 'auto',
                    width: isMobile ? '100%' : 400, maxWidth: '100vw',
                    zIndex: 50,
                    transform: visible ? 'translateX(0)' : 'translateX(100%)',
                    transition: 'transform 0.28s cubic-bezier(0.4,0,0.2,1)',
                }}
            >
                {/* Header: a small navy record hero (#448) */}
                <header className="dark-island flex items-start gap-2 pt-[18px] pb-[18px] pl-5 pr-3 shrink-0 bg-[color:var(--color-hero-bg)]">
                    <div className="min-w-0 flex-1 grid gap-[5px]">
                        <div id="attach-source-eyebrow" className="eyebrow text-text-secondary break-words">{eyebrow}</div>
                        <h2 id="attach-source-title" className="serif text-xl leading-tight font-semibold text-text m-0 break-words">{factLabel}</h2>
                        {factLine && (
                            <div className="text-sm text-text-secondary">
                                {factDate && <span className="date-mono">{factDate}</span>}
                                {factDate && factDetail && ' · '}
                                {factDetail}
                            </div>
                        )}
                    </div>
                    <button type="button" onClick={handleClose} aria-label={tc('close')} title={tc('close')}
                        className="grid place-items-center w-8 h-8 shrink-0 rounded-btn text-text-secondary hover:text-text hover:bg-surface-2 cursor-pointer focus-ring pointer-coarse:w-11 pointer-coarse:h-11">
                        <X className="w-[18px] h-[18px]" aria-hidden="true" />
                    </button>
                </header>

                {/* Inline error banner */}
                {error && (
                    <div role="alert" className="text-sm py-2.5 px-4 shrink-0 bg-error-bg text-error border-0 border-b border-solid border-border">
                        {error}
                    </div>
                )}

                {/* Body */}
                <div className="flex-1 min-h-0 flex flex-col">
                    {view === 'main' ? renderMain() : view === 'create' ? renderCreate() : null}
                    {/* Kept mounted, so edited details and opened sites survive a trip back to the list. */}
                    {research && (
                        <ScrollArea hidden={view !== 'search'} className="flex-1 min-h-0 bg-column">
                            {canCite && <div className="px-4 pt-4">{backLink(t('back_to_sources'), backToList)}</div>}
                            <SearchRecordsPanel
                                subject={research}
                                canCite={canCite && !isPending}
                                cited={cited}
                                onFound={startCite}
                            />
                        </ScrollArea>
                    )}
                </div>
            </div>
        </>
    );
}
