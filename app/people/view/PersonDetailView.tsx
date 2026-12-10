'use client';

import { useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { EVENT_TYPES, getEventDisplayType } from '@/lib/db/schema';
import { formatDateForDisplay, sortableYear } from '@/lib/date-utils';
import { useDateQualifierWords } from '@/app/components/date-input/aliases';
import { getDataClient } from '@/lib/data';
import { isRecordGone } from '@/lib/utils/data-error';
import { useErrorToast } from '@/app/components/useErrorToast';
import { DetailSkeleton, Skeleton } from '@/app/components/SkeletonLoader';
import RecordNotFound from '@/app/components/RecordNotFound';
import CitationDrawer from '@/app/components/CitationDrawer';
import { personResearchSubject } from '@/lib/research/subject';
import CitationPreview from '@/app/components/citations/CitationPreview';
import { CiteSheets, type CiteSheetTarget, type CiteSheetsSlot } from '@/app/components/citations/CiteSheets';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { citationFactFor, datedFactValue, describeCitationFact, groupCitationFactsBySource, numberSources, withFallbackCitationFacts } from '@/app/components/citations/factDescriptors';
import { FACT_TABLES } from '@/lib/db/fact-tables';
import InlineEventEditor from '@/app/components/InlineEventEditor';
import ConfirmDialog from '@/app/components/ConfirmDialog';
import { useLanguage } from '@/app/components/LanguageProvider';
import LocationJourneyModal, { type JourneyStop } from '@/app/components/LocationJourneyModal';
import AddMediaModal from '@/app/components/media/AddMediaModal';
import { NamesPanel } from '@/app/components/person-form/NamesPanel';
import { DetailBody, PageShell, InlineDataError, SectionAdd, SectionEmpty, SectionHeader, cx } from '@/app/components/ui';
import { canAddVitalEvent, compareTimelineItems, countDescendants, fullName } from './derive';
import { usePersonDetail } from './usePersonDetail';
import { PersonSummaryView } from './PersonSummaryView';
import { LifeEventsPanel } from './LifeEventsPanel';
import { biographyNote, visibleNotes } from '@/app/components/notes/OwnerNotesCard';
import type { NameVariantDates, Note } from '@/lib/data/types';
import type { PersonGalleryMedia } from '@/lib/db/schema';
import MediaLightbox from '@/app/components/lightbox/MediaLightbox';
import { useChange } from './mobile/useChange';
import { timelineFacts as ownTimelineFacts } from './mobile/model';
import { PersonCover } from './desktop/PersonCover';
import { PhoneTrailRow, SessionTrail } from '@/app/components/trail/SessionTrail';
import { useSessionTrail } from '@/app/components/trail/useSessionTrail';
import { FamilyRail } from './desktop/FamilyRail';
import { EditPersonDialog } from './desktop/EditPersonDialog';
import { SourcesSection } from './desktop/SourcesSection';
import { NotesSection } from './desktop/NotesSection';
import { PersonGalleryCard } from './PersonGalleryCard';
import { DescendantsPanel } from './DescendantsPanel';
import { useReturnFocus, useReturnFocusTo } from '@/app/hooks/useReturnFocus';
import { useDataCheckMarks } from '@/app/components/data-checks/marks';
import { MobilePersonPage, MobilePersonSkeleton } from './mobile/MobilePersonPage';
import { PersonMergeFlow } from '@/app/components/person-merge/PersonMergeFlow';
import { factPlaceEntry } from '@/lib/places/place-key';

export default function PersonDetailsClient() {
    const router = useRouter();
    const t = useTranslations('personDetail');
    const te = useTranslations('editPerson');
    const tc = useTranslations('common');
    const tTypes = useTranslations('eventTypes');
    const tNotes = useTranslations('notes');
    const tDesk = useTranslations('personDesktop');
    const tChecks = useTranslations('dataChecks');
    const tKit = useTranslations('detailKit');
    const { language } = useLanguage();
    const dateWords = useDateQualifierWords();
    const d = usePersonDetail();
    const {
        id, activeTreeId, activePermission, person, summary, media, citationMap, variants,
        personError, mediaError, citationsError, variantsError, citationsReady,
        mediaLoading, variantsLoading,
        placeCoords, phase, showDescendants, setShowDescendants, attachTarget, setAttachTarget,
        citationPreview, setCitationPreview,
        showInlineEvent, setShowInlineEvent, showUpload, setShowUpload, showJourney, setShowJourney,
        fetchPerson, fetchMedia, fetchCitations, refreshVariants, renderCitePin,
    } = d;
    const { reportError } = useErrorToast();
    // This person's dates to check (#833), re-checked whenever the person reloads.
    const personId = Number(id);
    const marks = useDataCheckMarks({ personId: Number.isInteger(personId) && personId > 0 ? personId : undefined }, person);
    // The heading's "Add event" and the timeline's phantom row both open the add-event
    // panel and unmount while it is open; closing hands focus back to the one used (#690, #157).
    const eventOpeners = useReturnFocusTo<'head' | 'phantom'>(showInlineEvent);
    const openAddEvent = (from: 'head' | 'phantom') => { eventOpeners.opened(from); setShowInlineEvent(true); };
    // The heading's "Add name" opens NamesPanel's add panel (#157); the section is one
    // line while the person has only the name on record and nothing is being added.
    const [namesAddRequest, setNamesAddRequest] = useState(0);
    const [namesAdding, setNamesAdding] = useState(false);
    const addNameRef = useReturnFocus(namesAdding);
    const [notesEmpty, setNotesEmpty] = useState(false);
    // Mirrored from NotesSection so the hero quote can render the preferred note
    // without a second fetch of the same rows (ADR 0010/0012). The hero writes
    // through its own client calls, so it bumps notesRefresh to pull the list back
    // in sync rather than the two surfaces each holding their own copy.
    const [notes, setNotes] = useState<Note[]>([]);
    const [notesRefresh, setNotesRefresh] = useState(0);
    // Notes → Biography opens the cover's biography editor.
    const [bioRequest, setBioRequest] = useState(0);
    // The rail reports the person's WHOLE list, fact-scoped rows included, because the
    // timeline needs those to count its Birth/Death notes. Everything the rail itself
    // shows — its heading count, and the hero quote below — reads this narrowed view
    // instead, so a birth note never turns up in either.
    const railNotes = visibleNotes(notes, 'unscoped');
    // Preferred note, else the oldest imported or legacy one (`biographyNote`, #902).
    // The fallback matters for every person who predates the preferred concept: a
    // strict read would show an empty biography to people who plainly have one.
    // Editing a fallback note promotes it (see PersonCover's Biography), so the slot converges
    // on an explicit choice. Narrowed first: an imported birth note carrying
    // IsPrimary = 1 would otherwise be quoted as the person's biography.
    const primaryNote = biographyNote(railNotes);
    const canEdit = activePermission !== 'view';
    // Writes need !== 'view'; deletes additionally exclude 'contribute' — the
    // server rejects those (lib/services/people.ts). Showing a button that
    // always 403s is the bug this closes (follow-up item 10).
    const canDelete = activePermission === 'owner' || activePermission === 'edit';
    // The phone page cites through sheets (#1049); the desktop page keeps the sidebar.
    const phoneCites = useIsMobile();
    // Desktop writes report the mobile way: reload, then the Undo toast (editors only).
    const run = useChange({
        treeId: activeTreeId,
        canUndo: canDelete,
        onChanged: async () => {
            setNotesRefresh((n) => n + 1);
            await Promise.all([fetchPerson(), fetchCitations(), refreshVariants(), fetchMedia()]);
        },
    });

    // Names & aliases (Task 7) — mutations call the data client directly (mirrors
    // usePersonForm's addNameVariant/removeNameVariant/updateNameVariant/
    // setPrimaryVariant), then refresh the variants list. `variantsBusy` disables
    // NamesPanel's controls for the duration of any single mutation.
    const [variantsBusy, setVariantsBusy] = useState(false);

    const handleAddVariant = useCallback(async (type: string, name: string, dates: NameVariantDates) => {
        if (!person) return;
        setVariantsBusy(true);
        try {
            const client = await getDataClient();
            await client.people.createNameVariant(person.Id, { Type: type, Name: name, ...dates }, activeTreeId);
            await refreshVariants();
        } catch (e) {
            // The person was deleted out from under this page (a GEDCOM overwrite
            // import re-creates everyone with fresh ids). Reload so the existing
            // not-found state renders instead of the write failing silently. This
            // branch stays AHEAD of reportError so the reload wins over a toast.
            if (isRecordGone(e)) { window.location.reload(); return; }
            reportError(e);
        } finally {
            setVariantsBusy(false);
        }
    }, [person, activeTreeId, refreshVariants, reportError]);

    const handleRenameVariant = useCallback(async (variantId: number, name: string, dates: NameVariantDates) => {
        if (!person) return;
        setVariantsBusy(true);
        try {
            const client = await getDataClient();
            await client.people.updateNameVariant(person.Id, variantId, name, activeTreeId, dates);
            await refreshVariants();
        } catch (e) {
            // The person was deleted out from under this page (a GEDCOM overwrite
            // import re-creates everyone with fresh ids). Reload so the existing
            // not-found state renders instead of the write failing silently. This
            // branch stays AHEAD of reportError so the reload wins over a toast.
            if (isRecordGone(e)) { window.location.reload(); return; }
            reportError(e);
        } finally {
            setVariantsBusy(false);
        }
    }, [person, activeTreeId, refreshVariants, reportError]);

    const handleRemoveVariant = useCallback(async (variantId: number) => {
        if (!person) return;
        setVariantsBusy(true);
        try {
            const client = await getDataClient();
            await client.people.removeNameVariant(person.Id, variantId, activeTreeId);
            await refreshVariants();
        } catch (e) {
            // The person was deleted out from under this page (a GEDCOM overwrite
            // import re-creates everyone with fresh ids). Reload so the existing
            // not-found state renders instead of the write failing silently. This
            // branch stays AHEAD of reportError so the reload wins over a toast.
            if (isRecordGone(e)) { window.location.reload(); return; }
            reportError(e);
        } finally {
            setVariantsBusy(false);
        }
    }, [person, activeTreeId, refreshVariants, reportError]);

    const handleSetPrimaryVariant = useCallback(async (variantId: number | null) => {
        if (!person) return;
        setVariantsBusy(true);
        try {
            const client = await getDataClient();
            if (variantId == null) {
                const current = variants.find((v) => v.IsPrimary);
                if (current) await client.people.setPrimaryNameVariant(person.Id, current.Id, false, activeTreeId);
            } else {
                await client.people.setPrimaryNameVariant(person.Id, variantId, true, activeTreeId);
            }
            await refreshVariants();
        } catch (e) {
            // The person was deleted out from under this page (a GEDCOM overwrite
            // import re-creates everyone with fresh ids). Reload so the existing
            // not-found state renders instead of the write failing silently. This
            // branch stays AHEAD of reportError so the reload wins over a toast.
            if (isRecordGone(e)) { window.location.reload(); return; }
            reportError(e);
        } finally {
            setVariantsBusy(false);
        }
    }, [person, activeTreeId, variants, refreshVariants, reportError]);

    // Edit person (#49) and the delete confirm. Birth and death are edited on the timeline.
    const [editOpen, setEditOpen] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [deleting, setDeleting] = useState(false);
    // Merge with another person (#28): the picker, the side-by-side review and done.
    const [mergeOpen, setMergeOpen] = useState(false);
    // The portrait opens in the lightbox, where it can be changed (#49).
    const [viewing, setViewing] = useState<PersonGalleryMedia | null>(null);
    const lifeEventsRef = useRef<HTMLElement>(null);

    const handleDeletePerson = useCallback(async () => {
        if (!person) return;
        setDeleting(true);
        try {
            const client = await getDataClient();
            await client.people.remove(person.Id, activeTreeId);
            router.push('/people');
        } catch (e) {
            // Reset the dialog + spinner on ANY error (handled or not) so the
            // confirm can never get stuck spinning; then surface the failure.
            setDeleting(false);
            setShowDeleteConfirm(false);
            reportError(e);
        }
    }, [person, activeTreeId, router, reportError]);
    // The session trail (#26): this person joins it once loaded.
    const trail = useSessionTrail(person ? { type: 'person', key: String(person.Id), label: fullName(person, tc('unknown')) } : null);

    if (!person) {
        // Full record not ready yet. While loading, prefer an instant hero painted
        // from the cached identity summary (#2); else the skeleton (slow cold load)
        // or the brief pending surface. A finished load with no record ⇒ not found.
        const stillLoading = phase === 'loading' || phase === 'pending';
        if (personError) {
            return (
                <PageShell variant="detail">
                    <InlineDataError message={personError} retryLabel={tc('retry')} onRetry={fetchPerson} />
                </PageShell>
            );
        }
        // Phones paint the phone page's own shapes while loading, never the desktop hero.
        if (summary && stillLoading) {
            return (
                <>
                    <div className="contents max-md:hidden"><PersonSummaryView summary={summary} treeId={activeTreeId} /></div>
                    <div className="contents md:hidden"><MobilePersonSkeleton /></div>
                </>
            );
        }
        if (phase === 'loading') {
            return (
                <>
                    <div className="contents max-md:hidden"><DetailSkeleton /></div>
                    <div className="contents md:hidden"><MobilePersonSkeleton /></div>
                </>
            );
        }
        if (phase === 'pending') return <PageShell variant="detail" busy />;
        return <RecordNotFound record="person" />;
    }

    // Ordered, geocoded stops for the journey modal: Birth, events, Death — in
    // chronological order, only those with resolved coordinates.
    // The rail's sketch draws the same stops, each labelled with its year.
    const journey = (() => {
        const raw: { year: number | null; place: string; placeId: number | null; title: string; date: string | null }[] = [];
        if (person.BirthPlace) raw.push({ year: sortableYear(person.BirthDate), place: person.BirthPlace, placeId: person.BirthPlaceId ?? null, title: t('fact_birth'), date: person.BirthDate });
        for (const ev of person.events ?? []) {
            if (ev.Place) raw.push({ year: sortableYear(ev.Date), place: ev.Place, placeId: ev.PlaceId ?? null, title: getEventDisplayType(ev.Type), date: ev.Date });
        }
        if (person.DeathPlace) raw.push({ year: sortableYear(person.DeathDate), place: person.DeathPlace, placeId: person.DeathPlaceId ?? null, title: t('fact_death'), date: person.DeathDate });
        raw.sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity));
        return raw
            .map(r => {
                const c = factPlaceEntry(placeCoords, r.place, r.placeId);
                if (!c) return null;
                const stop: JourneyStop = { lat: c.lat, lng: c.lng, label: r.place, title: r.title, date: r.date ? formatDateForDisplay(r.date, language, dateWords) : null };
                return { stop, sketch: { lat: c.lat, lng: c.lng, label: r.place, year: r.date?.match(/\d{4}/)?.[0] ?? null } };
            })
            .filter((s) => s !== null);
    })();
    const journeyStops: JourneyStop[] = journey.map((j) => j.stop);

    const factValue = (date: string | null | undefined, place: string | null | undefined) =>
        datedFactValue(date ? formatDateForDisplay(date, language, dateWords) : null, place, tc('unknown'));
    const variantLabel = (type: string) => {
        switch (type) {
            case 'Given': return t('vtype_given');
            case 'Nickname': return t('vtype_nickname');
            case 'Maiden': return t('vtype_maiden');
            case 'Married': return t('vtype_married');
            case 'Anglicized': return t('vtype_anglicized');
            case 'Alias': return t('vtype_alias');
            default: return type;
        }
    };
    // Page order (#754): the timeline as LifeEventsPanel sorts it, then the
    // Names panel, then whole-person citations, which only the rail shows.
    const timelineFacts = [
        { type: 'BIRT', sortKey: sortableYear(person.BirthDate), fact: describeCitationFact(citationMap, FACT_TABLES.PERSON_BIRTH, person.Id, t('fact_birth'), factValue(person.BirthDate, person.BirthPlace)) },
        ...(person.events ?? []).map(event => ({ type: event.Type, sortKey: sortableYear(event.Date), fact: describeCitationFact(
            citationMap,
            FACT_TABLES.EVENTS,
            event.Id,
            EVENT_TYPES[event.Type] ? tTypes(event.Type as Parameters<typeof tTypes>[0]) : getEventDisplayType(event.Type),
            factValue(event.Date, event.Place),
        ) })),
        { type: 'DEAT', sortKey: sortableYear(person.DeathDate), fact: describeCitationFact(citationMap, FACT_TABLES.PERSON_DEATH, person.Id, t('fact_death'), factValue(person.DeathDate, person.DeathPlace)) },
    ].sort(compareTimelineItems).map(item => item.fact);
    const personCitationFacts = withFallbackCitationFacts([
        ...timelineFacts,
        describeCitationFact(citationMap, FACT_TABLES.PERSON_NAME, person.Id, t('col_name'), fullName(person, tc('unknown'))),
        ...variants.map(variant => describeCitationFact(citationMap, FACT_TABLES.NAME_VARIANT, variant.Id, variantLabel(variant.Type), variant.Name)),
        describeCitationFact(citationMap, FACT_TABLES.PEOPLE, person.Id, t('this_person'), fullName(person, tc('unknown'))),
    ], citationMap, (table, factId) => tc('citation_fact_fallback', { table, id: factId }));
    const sourceNumbers = numberSources(personCitationFacts);
    const attachFact = attachTarget ? citationFactFor(personCitationFacts, attachTarget) : null;
    const research = attachFact ? personResearchSubject(person, variants, attachFact.factTable, attachFact.factId, new Date().getFullYear()) : null;
    const renderNumberedCitePin = (factTable: string, factId: number, factLabel: string) =>
        renderCitePin(factTable, factId, factLabel, sourceNumbers);
    const previewTarget = citationPreview ? {
        ...citationPreview,
        fact: personCitationFacts.find(f => f.factTable === citationPreview.fact.factTable && f.factId === citationPreview.fact.factId) ?? citationPreview.fact,
    } : null;

    const phoneCiteTarget: CiteSheetTarget | null = previewTarget
        ? { fact: previewTarget.fact, start: 'view', citationId: previewTarget.citation.Id }
        : attachTarget && attachFact && (canEdit || (attachTarget.initialView === 'search' && research))
            ? {
                fact: attachFact,
                start: attachTarget.initialCitationId ? 'edit' : attachTarget.initialView === 'search' ? 'search' : 'pick',
                citationId: attachTarget.initialCitationId,
            }
            : null;
    // A pin's sheet can lead to Search online records too, so the subject follows whichever fact is open.
    const phoneResearch = phoneCiteTarget && phoneCiteTarget.fact !== attachFact
        ? personResearchSubject(person, variants, phoneCiteTarget.fact.factTable, phoneCiteTarget.fact.factId, new Date().getFullYear())
        : research;

    // A sheet that cites from inside itself (the event sheet) renders its own copy, so it nests.
    const citeSheets: CiteSheetsSlot = (target, onClose, onPending) => (
        <CiteSheets
            target={target}
            subject={fullName(person)}
            sourceNumbers={sourceNumbers}
            canCite={canEdit}
            canDelete={canDelete}
            research={target ? personResearchSubject(person, variants, target.fact.factTable, target.fact.factId, new Date().getFullYear()) : null}
            onClose={onClose}
            onChanged={fetchCitations}
            onPending={onPending}
        />
    );

    const role = activePermission === 'view' ? 'viewer' : canDelete ? 'editor' : 'contributor';
    const citePins = (fact: { factTable: string; factId: number }, label: string) => {
        // Viewers get no "No source" prompts on phones; chips still open the source.
        if (role === 'viewer' && !(citationMap[`${fact.factTable}:${fact.factId}`]?.length)) return null;
        return renderNumberedCitePin(fact.factTable, fact.factId, label);
    };
    // Null until the names first load, so the heading falls back to the person row.
    const loadedVariants = variantsLoading && variants.length === 0 ? null : variants;
    // Names, notes and the portrait live outside the person row, so a phone edit
    // (and a merge that kept this record) reloads them too.
    const reloadAll = async () => {
        setNotesRefresh((n) => n + 1);
        await Promise.all([fetchPerson(), fetchCitations(), refreshVariants(), fetchMedia()]);
    };
    const phonePage = (
        <MobilePersonPage
            trailRow={<PhoneTrailRow trail={trail} />}
            person={person}
            media={media}
            variants={variants}
            variantsLoaded={loadedVariants != null}
            notes={notes}
            biography={primaryNote}
            facts={personCitationFacts}
            sourceNumbers={sourceNumbers}
            marks={marks}
            treeId={activeTreeId}
            role={role}
            language={language}
            placeCoords={placeCoords}
            descendants={countDescendants(person)}
            citePins={citePins}
            citeSheets={citeSheets}
            onShowDescendants={() => setShowDescendants(true)}
            onCite={(fact, label) => setAttachTarget({ factTable: fact.factTable, factId: fact.factId, factLabel: label, initialView: 'add' })}
            onAddMedia={() => setShowUpload(true)}
            onMediaChanged={fetchMedia}
            onChanged={reloadAll}
            onMerge={() => setMergeOpen(true)}
        />
    );

    const lifeEventsCount = ownTimelineFacts(person).length;
    // "11 also on the timeline": media that a Birth, Death or event row shows too.
    const onEvents = new Set((person.events ?? []).flatMap((e) => (e.media ?? []).map((m) => m.Id)));
    const timelineMediaCount = media.filter((m) => onEvents.has(m.Id) || (m.OwnerFacts?.length ?? 0) > 0).length;

    // #157: each section's Add sits on its heading, and an empty section is one line.
    const addEventShown = canEdit && !showInlineEvent;
    const mediaEmpty = media.length === 0 && !mediaLoading && !mediaError;
    const addMedia = canEdit ? <SectionAdd label={tDesk('add_media')} onClick={() => setShowUpload(true)} /> : null;
    const namesEmpty = variants.length === 0 && !variantsLoading && !variantsError && !namesAdding;
    const addName = canEdit && !namesAdding
        ? <SectionAdd ref={addNameRef} label={t('add_name')} onClick={() => {
            // With no names yet the section is a one-line empty state and NamesPanel
            // isn't mounted; marking it as adding mounts the panel with its form open.
            if (namesEmpty) setNamesAdding(true);
            else setNamesAddRequest((n) => n + 1);
        }} disabled={variantsBusy} />
        : null;
    const sourcesEmpty = groupCitationFactsBySource(personCitationFacts).length === 0 && !citationsError;
    const toVital = (which: 'birth' | 'death') => {
        setEditOpen(false);
        // After the dialog has closed and handed focus back, go to the row.
        window.setTimeout(() => {
            const section = lifeEventsRef.current;
            const row = section?.querySelector<HTMLElement>(`#${which}`) ?? section;
            row?.scrollIntoView({ block: 'center' });
            row?.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });
        }, 0);
    };

    return (
        <>
            <PageShell variant="detail" topBar={phonePage} contentClassName="max-md:hidden">

                {personError && (
                    <InlineDataError
                        message={personError}
                        retryLabel={tc('retry')}
                        onRetry={fetchPerson}
                        className="mb-5"
                    />
                )}

                <PersonCover
                    trail={<SessionTrail trail={trail} />}
                    person={person}
                    variants={loadedVariants}
                    media={media}
                    treeId={activeTreeId}
                    role={role}
                    biography={primaryNote}
                    bioRequest={bioRequest}
                    run={run}
                    onEdit={() => setEditOpen(true)}
                    hasDescendants={countDescendants(person) > 0}
                    onDescendants={() => setShowDescendants(true)}
                    onDelete={() => setShowDeleteConfirm(true)}
                    onMerge={() => setMergeOpen(true)}
                    onAddPortrait={() => setShowUpload(true)}
                    onOpenPortrait={setViewing}
                />

                <DetailBody
                    divided
                    sheet
                    ruled
                    index={[
                        { id: 'life-events', label: t('life_events') },
                        { id: 'media', label: tDesk('media'), empty: media.length === 0 && !mediaLoading && !mediaError },
                        { id: 'names', label: tDesk('names') },
                        { id: 'notes', label: tNotes('section_title'), empty: notesEmpty },
                        { id: 'sources', label: tDesk('sources'), empty: sourcesEmpty },
                    ]}
                    rail={(
                        <FamilyRail
                            person={person}
                            portrait={media.find((m) => m.IsPersonPrimary)}
                            treeId={activeTreeId}
                            canEdit={canEdit}
                            canDelete={canDelete}
                            journey={journey.map((j) => j.sketch)}
                            onShowJourney={() => setShowJourney(true)}
                            onChanged={fetchPerson}
                            run={run}
                        />
                    )}
                >
                    <section ref={lifeEventsRef} id="life-events" aria-labelledby="life-events-title">
                        <SectionHeader
                            level="label"
                            headingId="life-events-title"
                            title={t('life_events')}
                            // Relatives' rows aren't counted here (#49).
                            count={lifeEventsCount}
                            // The dates to check stay beside Add event; "N of N sourced" is gone (#157).
                            action={(marks.open.length > 0 || addEventShown) && (
                                <>
                                    {marks.open.length > 0 && <span className="ledger-flag">{tChecks('flag_count', { count: marks.open.length })}</span>}
                                    {addEventShown && <SectionAdd ref={eventOpeners.ref('head')} label={t('add_event')} onClick={() => openAddEvent('head')} />}
                                </>
                            )}
                        />
                        <LifeEventsPanel
                            person={person}
                            marks={marks}
                            run={run}
                            language={language}
                            renderCitePin={renderNumberedCitePin}
                            tTypes={tTypes}
                            canEdit={canEdit}
                            canDelete={canDelete}
                            onChanged={() => { fetchPerson(); fetchCitations(); }}
                            personNotes={notes}
                            personMedia={media}
                            onMediaChanged={fetchMedia}
                            addEvent={addEventShown ? { label: tKit('add_an_event'), onClick: () => openAddEvent('phantom') } : undefined}
                            addEventRef={eventOpeners.ref('phantom')}
                            footer={canEdit && showInlineEvent && (
                                <div className="p-3">
                                    <InlineEventEditor
                                        target={{ kind: 'person', personId: parseInt(id, 10) }}
                                        allowVital={{
                                            birth: canAddVitalEvent(person, 'BIRT'),
                                            death: canAddVitalEvent(person, 'DEAT'),
                                        }}
                                        onCancel={() => setShowInlineEvent(false)}
                                        onRefresh={() => {
                                            fetchPerson();
                                            fetchCitations();
                                        }}
                                        onSaved={() => {
                                            setShowInlineEvent(false);
                                            fetchPerson();
                                            fetchCitations();
                                        }}
                                    />
                                </div>
                            )}
                        />
                    </section>

                    {(canEdit || media.length > 0 || mediaError) && (mediaEmpty ? (
                    <section id="media" aria-labelledby="media-title" className="is-empty">
                        <SectionEmpty headingId="media-title" title={tDesk('media')} action={addMedia}>{tDesk('none_yet')}</SectionEmpty>
                    </section>
                    ) : (
                    <section id="media" aria-labelledby="media-title">
                        <SectionHeader
                            level="label"
                            headingId="media-title"
                            title={tDesk('media')}
                            count={media.length}
                            action={(timelineMediaCount > 0 || addMedia) && (
                                <>
                                    {timelineMediaCount > 0 && <span>{tDesk('media_on_timeline', { count: timelineMediaCount })}</span>}
                                    {addMedia}
                                </>
                            )}
                        />
                        {mediaError && (
                            <InlineDataError message={mediaError} retryLabel={tc('retry')} onRetry={fetchMedia} className="mb-3" />
                        )}
                        {mediaError && media.length === 0 ? null : mediaLoading && media.length === 0 ? (
                            <Skeleton className="h-24 w-full" />
                        ) : (
                            <PersonGalleryCard
                                media={media}
                                personId={Number(id)}
                                treeId={activeTreeId}
                                canEdit={canEdit}
                                canDelete={canDelete}
                                onPrimaryChanged={fetchMedia}
                            />
                        )}
                    </section>
                    ))}

                    <section id="names" aria-labelledby="names-title" className={cx(namesEmpty && 'is-empty')}>
                        {namesEmpty ? (
                            <SectionEmpty headingId="names-title" title={tDesk('names')} action={addName}>
                                {/* The name keeps its cite pin, the only way to cite it. */}
                                <span className="section-empty__lead">
                                    <span className="section-empty__name serif">{fullName(person)}</span>
                                    {renderNumberedCitePin(FACT_TABLES.PERSON_NAME, person.Id, t('col_name'))}
                                </span>
                            </SectionEmpty>
                        ) : (<>
                        <SectionHeader level="label" headingId="names-title" title={tDesk('names')} action={addName} />
                        {variantsError && (
                            <InlineDataError message={variantsError} retryLabel={tc('retry')} onRetry={refreshVariants} className="mb-3" />
                        )}
                        {variantsError && variants.length === 0 ? null : variantsLoading && variants.length === 0 ? (
                            <div className="card card-pad" aria-busy="true"><Skeleton className="h-20 w-full" /></div>
                        ) : (
                            <NamesPanel
                                person={person}
                                variants={variants}
                                renderCitePin={renderNumberedCitePin}
                                canEdit={canEdit}
                                canDelete={canDelete}
                                onAdd={handleAddVariant}
                                onRename={handleRenameVariant}
                                onRemove={handleRemoveVariant}
                                onSetPrimary={handleSetPrimaryVariant}
                                busy={variantsBusy}
                                addRow={false}
                                addRequest={namesAddRequest}
                                startAdding={namesAdding}
                                onAddingChange={setNamesAdding}
                            />
                        )}
                        </>)}
                    </section>

                    {/* Notes: every note about the person, labelled by what it is about
                        (ADR 0043). It owns the fetch for the whole page: the biography and
                        the timeline's Birth/Death counts both read its report. */}
                    <NotesSection
                            person={person}
                            treeId={activeTreeId}
                            canEdit={canEdit}
                            canDelete={canDelete}
                            run={run}
                            refreshKey={notesRefresh}
                            onNotesChange={setNotes}
                            onEmptyChange={setNotesEmpty}
                            onEditBiography={() => setBioRequest((n) => n + 1)}
                        />

                    <SourcesSection
                        facts={personCitationFacts}
                        title={t('sources_cited')}
                        treeId={activeTreeId}
                        canEdit={canEdit}
                        canDelete={canDelete}
                        onChanged={() => { void fetchCitations(); }}
                        notice={citationsError && (
                            <InlineDataError message={citationsError} retryLabel={tc('retry')} onRetry={fetchCitations} className="mb-3" />
                        )}
                    />
                </DetailBody>
            </PageShell>

            {/* Outside the content column, which phones hide behind their own page. */}
            {showUpload && (
                <AddMediaModal
                    target={{ kind: 'owner', ownerTable: 'People', ownerId: Number(id) }}
                    treeId={activeTreeId}
                    targetName={fullName(person)}
                    relevantPersonIds={[Number(id)]}
                    onClose={() => setShowUpload(false)}
                    onMediaChanged={fetchMedia}
                    onAdded={() => setShowUpload(false)}
                />
            )}

            <EditPersonDialog
                open={editOpen}
                onClose={() => setEditOpen(false)}
                person={person}
                treeId={activeTreeId}
                language={language}
                run={run}
                onEditVital={toVital}
            />

            {viewing && (
                <MediaLightbox
                    items={[viewing]}
                    index={0}
                    treeId={activeTreeId}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    context="person"
                    galleryPersonId={person.Id}
                    galleryPersonName={person}
                    onClose={() => setViewing(null)}
                    onChangeIndex={() => {}}
                    onPrimaryChanged={fetchMedia}
                    onTagsChanged={fetchMedia}
                    onDeleted={() => { setViewing(null); fetchMedia(); }}
                />
            )}

            {/* Descendants slide-in panel */}
            {showDescendants && (
                <DescendantsPanel
                    person={person}
                    treeId={activeTreeId}
                    onClose={() => setShowDescendants(false)}
                />
            )}

            {/* Not gated on citationsReady: every opener already is, and a refetch after a
                save would unmount the drawer, losing the search a cite returns to (#1029). */}
            {phoneCites && (
                <CiteSheets
                    target={phoneCiteTarget}
                    subject={fullName(person)}
                    sourceNumbers={sourceNumbers}
                    canCite={canEdit}
                    canDelete={canDelete}
                    research={phoneResearch}
                    onClose={() => { setAttachTarget(null); setCitationPreview(null); }}
                    onChanged={fetchCitations}
                />
            )}

            {!phoneCites && attachTarget && (canEdit || (attachTarget.initialView === 'search' && research)) && attachFact && (
                <CitationDrawer
                    title={fullName(person)}
                    fact={attachFact}
                    canDetach={canDelete}
                    sourceNumbers={sourceNumbers}
                    canCite={canEdit}
                    research={research}
                    initialCitationId={attachTarget.initialCitationId}
                    initialView={attachTarget.initialView}
                    onClose={() => setAttachTarget(null)}
                    onChanged={fetchCitations}
                />
            )}

            {!phoneCites && previewTarget && (
                <CitationPreview
                    target={previewTarget}
                    sourceNumbers={sourceNumbers}
                    canEdit={canEdit && citationsReady}
                    onClose={() => setCitationPreview(null)}
                    onEdit={(citation) => {
                        if (!citationsReady) return;
                        setCitationPreview(null);
                        setAttachTarget({
                            factTable: previewTarget.fact.factTable,
                            factId: previewTarget.fact.factId,
                            factLabel: previewTarget.fact.label,
                            initialCitationId: citation.Id,
                            initialView: 'editor',
                        });
                    }}
                />
            )}

            {showJourney && journeyStops.length > 0 && (
                <LocationJourneyModal stops={journeyStops} onClose={() => setShowJourney(false)} />
            )}

            <PersonMergeFlow
                open={mergeOpen}
                onClose={() => setMergeOpen(false)}
                person={person}
                treeId={activeTreeId}
                onMerged={(keptId) => {
                    setMergeOpen(false);
                    if (keptId === person.Id) void reloadAll();
                    else router.replace(`/people/view?id=${keptId}`);
                }}
            />

            <ConfirmDialog
                open={showDeleteConfirm}
                variant="calm"
                tone="danger"
                title={te('delete_person')}
                body={te('delete_confirm', { name: fullName(person) })}
                confirmLabel={tc('yes_delete')}
                busy={deleting}
                onConfirm={handleDeletePerson}
                onCancel={() => setShowDeleteConfirm(false)}
            />
        </>
    );
}
