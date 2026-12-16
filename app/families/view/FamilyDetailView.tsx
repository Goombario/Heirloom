'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useLanguage } from '@/app/components/LanguageProvider';
import { useDateQualifierWords } from '@/app/components/date-input/aliases';
import { formatDateForDisplay, sortableYear } from '@/lib/date-utils';
import { OwnerNotesCard, biographyNote, visibleNotes } from '@/app/components/notes/OwnerNotesCard';
import type { Note } from '@/lib/data/types';
import { useChange } from '@/app/people/view/mobile/useChange';
import { SourcesSection } from '@/app/people/view/desktop/SourcesSection';
import { FamilyCover } from './desktop/FamilyCover';
import { FamilyRail } from './desktop/FamilyRail';
import { OwnerMediaCard } from '@/app/components/media/OwnerMediaCard';
import { DetailSkeleton } from '@/app/components/SkeletonLoader';
import RecordNotFound from '@/app/components/RecordNotFound';
import CitationDrawer from '@/app/components/CitationDrawer';
import { familyResearchSubject } from '@/lib/research/subject';
import CitationPreview from '@/app/components/citations/CitationPreview';
import { CiteSheets, type CiteSheetTarget, type CiteSheetsSlot } from '@/app/components/citations/CiteSheets';
import Cite from '@/app/components/Cite';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { chipCitations, citationFactFor, datedFactValue, describeCitationFact, groupCitationFactsBySource, numberSources, withFallbackCitationFacts } from '@/app/components/citations/factDescriptors';
import InlineEventEditor from '@/app/components/InlineEventEditor';
import { DetailBody, PageShell, InlineDataError, SectionAdd, SectionEmpty, SectionHeader } from '@/app/components/ui';
import { cx } from '@/app/components/ui/cx';
import { FACT_TABLES, isFactTableValue, type FactTableValue } from '@/lib/db/fact-tables';
import type { FamilyType } from '@/lib/db/schema';
import { familyEventLabel } from '@/app/components/familyEventTypes';
import { useFamilyDetail } from './useFamilyDetail';
import { FamilySummaryView } from './FamilySummaryView';
import { FamilyTypeDialog } from './desktop/FamilyTypeDialog';
import { useFamilyWrites } from './desktop/familyWrites';
import { coupleName } from './mobile/model';
import { PhoneTrailRow, SessionTrail } from '@/app/components/trail/SessionTrail';
import { useSessionTrail } from '@/app/components/trail/useSessionTrail';
import { hasRecordedDeath, partnerName, sortChildrenByBirth, partnershipKindKey, partnershipYears, earlierDeathPartner, endFromEvents } from './derive';
import { FamilyTimeline } from './sections';
import { useReturnFocus, useReturnFocusTo } from '@/app/hooks/useReturnFocus';
import { useDataCheckMarks } from '@/app/components/data-checks/marks';
import { MobilePersonSkeleton } from '@/app/people/view/mobile/MobilePersonPage';
import { MobileFamilyPage } from './mobile/MobileFamilyPage';
import type { OtherPartnerships as PhoneOtherPartnerships } from './mobile/panes';
import GuardedLink from '@/app/components/GuardedLink';
import { useRouter } from 'next/navigation';
import { FamilyMergeFlow } from '@/app/components/record-merge/FamilyMergeFlow';
import { FamilyMergePromptCard, useFamilyMergePrompt } from '@/app/components/record-merge/FamilyMergePrompt';

export default function FamilyDetailsClient() {
    const t = useTranslations('families');
    const tCommon = useTranslations('common');
    const tEvent = useTranslations('eventEdit');
    const { language } = useLanguage();
    const dateWords = useDateQualifierWords();
    const {
        familyId, details, summary, error, notFound, phase,
        partner1Families, partner2Families, partner1Error, partner2Error,
        retryPartner1, retryPartner2, citationMap, citationError, citationsReady, retryCitations,
        showInlineEvent, setShowInlineEvent, attachTarget, setAttachTarget,
        citationPreview, setCitationPreview,
        placeCoords, isOpen, toggle, fetchFamily, activeTreeId, activePermission,
    } = useFamilyDetail();
    // "+ Add event" unmounts while its panel is open; closing hands focus back (#690).
    // The heading's "Add event" and the timeline's phantom row both open the add-event
    // panel; closing hands focus back to the one used (#690, #157).
    const eventOpeners = useReturnFocusTo<'head' | 'phantom'>(showInlineEvent);
    const openAddEvent = (from: 'head' | 'phantom') => { eventOpeners.opened(from); setNewEventType(undefined); setShowInlineEvent(true); };
    // #157: Add media and Add note sit on their headings and open the cards' own panels.
    const [mediaAddRequest, setMediaAddRequest] = useState(0);
    const [notesAddRequest, setNotesAddRequest] = useState(0);
    const [notesAdding, setNotesAdding] = useState(false);
    const [notesLoaded, setNotesLoaded] = useState(false);
    const addNoteRef = useReturnFocus(notesAdding);

    const [editingHero, setEditingHero] = useState(false);
    const [noteCount, setNoteCount] = useState(0);
    const [familyNotes, setFamilyNotes] = useState<Note[]>([]);
    const [mediaCount, setMediaCount] = useState<number | null>(null);
    // About this family writes notes through its own calls: the Notes list refetches after.
    const [notesRefresh, setNotesRefresh] = useState(0);
    const tChecks = useTranslations('dataChecks');
    const tPhone = useTranslations('familyPhone');
    const tDesk = useTranslations('personDesktop');
    const tKit = useTranslations('detailKit');
    const tNotes = useTranslations('notes');
    const tMedia = useTranslations('ownerMedia');
    const run = useChange({
        treeId: activeTreeId,
        canUndo: activePermission === 'owner' || activePermission === 'edit',
        onChanged: () => { setNotesRefresh((n) => n + 1); return fetchFamily(); },
    });
    // The family's dates to check (#833): the hero flag and the timeline marks.
    const familyNum = Number(familyId);
    const marks = useDataCheckMarks({ familyId: Number.isInteger(familyNum) && familyNum > 0 ? familyNum : undefined }, details);
    // Phones cite through sheets, not the drawer and popover (#1062).
    const phoneCites = useIsMobile();

    const familyRole = activePermission === 'view' ? 'viewer' : activePermission === 'owner' || activePermission === 'edit' ? 'editor' : 'contributor';
    const writes = useFamilyWrites({
        familyId: familyNum,
        partner1: details?.husband ?? null,
        partner2: details?.wife ?? null,
        name: coupleName(details?.husband ?? null, details?.wife ?? null) || tPhone('family'),
        treeId: activeTreeId,
        role: familyRole,
        run,
    });
    // "Record a divorce or separation" opens Add event set to Divorce (#119, G7).
    const [newEventType, setNewEventType] = useState<string | undefined>(undefined);
    // The session trail (#26): this family joins it once loaded.
    const trail = useSessionTrail(details ? { type: 'family', key: String(familyNum), label: coupleName(details.husband ?? null, details.wife ?? null) || tPhone('family') } : null);
    // Merge with another family (#489): the dialog, and the rail's prompt for an exact copy.
    const [mergeFlow, setMergeFlow] = useState<{ otherId: number | null } | null>(null);
    const mergePrompt = useFamilyMergePrompt(familyRole === 'editor' && details ? familyNum : null, activeTreeId, details);
    const router = useRouter();

    if (!details) {
        // Full record not ready yet. While loading, prefer an instant hero painted
        // from the cached partnership summary; else the skeleton (slow cold load) or
        // the brief pending surface. A finished load with no record ⇒ not found below.
        const stillLoading = phase === 'loading' || phase === 'pending';
        // Phones paint the phone page's own shapes while loading, never the desktop hero.
        if (summary && stillLoading && !error) {
            return (
                <>
                    <div className="contents max-md:hidden"><FamilySummaryView summary={summary} treeId={activeTreeId} /></div>
                    <div className="contents md:hidden"><MobilePersonSkeleton /></div>
                </>
            );
        }
        if (phase === 'loading') {
            return (
                <>
                    <div className="contents max-md:hidden"><DetailSkeleton portrait="split" /></div>
                    <div className="contents md:hidden"><MobilePersonSkeleton /></div>
                </>
            );
        }
        if (phase === 'pending') return <PageShell variant="detail" busy />;
    }

    if (!details) {
        if (notFound || !error) return <RecordNotFound record="family" />;
        return (
            <PageShell variant="detail" className="flex flex-col" contentClassName="flex-1 flex items-center justify-center">
                <div className="w-full max-w-lg px-5 text-center">
                    <InlineDataError message={error} retryLabel={tCommon('retry')} onRetry={fetchFamily} className="mb-3 text-left" />
                    <Link href="/families" className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-link hover:bg-hover-surface rounded-lg transition-colors">{tCommon('back_to_families')}</Link>
                </div>
            </PageShell>
        );
    }

    const partner1 = details.husband;
    const partner2 = details.wife;
    const family = details.family;
    const children = sortChildrenByBirth(details.children);
    const canEdit = activePermission !== 'view';
    // Writes need !== 'view'; deletes additionally exclude 'contribute' — the
    // server rejects those (lib/services/families.ts). Showing a button that
    // always 403s is the bug this closes (follow-up item 10).
    const canDelete = activePermission === 'owner' || activePermission === 'edit';
    const relevantPersonIds = Array.from(new Set(
        [partner1?.Id, partner2?.Id, ...children.map((child) => child.Id)]
            .filter((id): id is number => id != null),
    ));

    const familyType = family.Type ?? null;
    // A divorce/annulment/separation ends the partnership even when both partners
    // outlive it, so the explicit end-event wins over the death derivation.
    const unionEnd = endFromEvents(details.events);
    const { began, ended } = partnershipYears(partner1, partner2, family.MarriageDate, unionEnd?.date);
    const earlierPartner = earlierDeathPartner(partner1, partner2);
    const ownerTitle = `${partnerName(partner1) || tCommon('unknown')} + ${partnerName(partner2) || tCommon('unknown')}`;
    const citationValue = (date: string | null | undefined, place: string | null | undefined) =>
        datedFactValue(date ? formatDateForDisplay(date, language, dateWords) : null, place, tCommon('unknown'));
    // Timeline order (#754), as FamilyTimeline builds and sorts its rows: dated
    // first, undated last. Children's recorded births and deaths carry pins too (#799).
    const childFirstName = (child: typeof children[number]) => (partnerName(child) || tCommon('unknown')).split(' ')[0];
    const timelineFacts = [
        { sortKey: sortableYear(family.MarriageDate), fact: describeCitationFact(citationMap, FACT_TABLES.FAMILIES, family.Id, t(partnershipKindKey(familyType)), citationValue(family.MarriageDate, family.MarriagePlace)) },
        { sortKey: sortableYear(family.MarriageDate), fact: describeCitationFact(citationMap, FACT_TABLES.FAMILY_MARRIAGE, family.Id, t(partnershipKindKey(familyType)), citationValue(family.MarriageDate, family.MarriagePlace)) },
        ...(details.events ?? []).map(event => ({ sortKey: sortableYear(event.Date), fact: describeCitationFact(
            citationMap, FACT_TABLES.EVENTS, event.Id, familyEventLabel(event.Type, tEvent), citationValue(event.Date, event.Place),
        ) })),
        ...children.filter(child => child.BirthDate || child.BirthPlace).map(child => ({ sortKey: sortableYear(child.BirthDate), fact: describeCitationFact(
            citationMap, FACT_TABLES.PERSON_BIRTH, child.Id, `${t('birth_label')} · ${childFirstName(child)}`, citationValue(child.BirthDate, child.BirthPlace),
        ) })),
        ...(details.childAdoptions ?? []).flatMap(event => {
            const child = children.find(c => c.Id === event.PersonId);
            return child ? [{ sortKey: sortableYear(event.Date), fact: describeCitationFact(
                citationMap, FACT_TABLES.EVENTS, event.Id, `${familyEventLabel('ADOP', tEvent)} · ${childFirstName(child)}`, citationValue(event.Date, event.Place),
            ) }] : [];
        }),
        ...children.filter(hasRecordedDeath).map(child => ({ sortKey: sortableYear(child.DeathDate), fact: describeCitationFact(
            citationMap, FACT_TABLES.PERSON_DEATH, child.Id, t('death_of', { name: childFirstName(child) }), citationValue(child.DeathDate, child.DeathPlace),
        ) })),
    ].sort((a, b) => (a.sortKey ?? Infinity) - (b.sortKey ?? Infinity)).map(item => item.fact);
    const familyCitationFacts = withFallbackCitationFacts(timelineFacts, citationMap, (table, factId) => tCommon('citation_fact_fallback', { table, id: factId }));

    // #157: each section's Add sits on its heading, and an empty section is one line.
    const addEventShown = canEdit && !showInlineEvent;
    const mediaEmpty = mediaCount === 0;
    const addMedia = canEdit ? <SectionAdd label={tMedia('add_button')} onClick={() => setMediaAddRequest((n) => n + 1)} /> : null;
    const notesEmpty = notesLoaded && noteCount === 0 && !notesAdding;
    const addNote = canEdit && !notesAdding
        ? <SectionAdd ref={addNoteRef} label={tNotes('add_button')} onClick={() => setNotesAddRequest((n) => n + 1)} />
        : null;
    const sourcesEmpty = groupCitationFactsBySource(familyCitationFacts).length === 0;
    const sourceNumbers = numberSources(familyCitationFacts);
    const attachFact = attachTarget ? citationFactFor(familyCitationFacts, attachTarget) : null;
    const research = attachFact ? familyResearchSubject(details, attachFact.factTable, attachFact.factId, new Date().getFullYear()) : null;
    const previewTarget = citationPreview ? {
        ...citationPreview,
        fact: familyCitationFacts.find(f => f.factTable === citationPreview.fact.factTable && f.factId === citationPreview.fact.factId) ?? citationPreview.fact,
    } : null;

    // The phone page (#1062): sheets instead of the drawer and the popover.
    const phoneCiteTarget: CiteSheetTarget | null = previewTarget
        ? { fact: previewTarget.fact, start: 'view', citationId: previewTarget.citation.Id }
        : attachTarget && attachFact && (canEdit || (attachTarget.initialView === 'search' && research))
            ? {
                fact: attachFact,
                start: attachTarget.initialCitationId ? 'edit' : attachTarget.initialView === 'search' ? 'search' : 'pick',
                citationId: attachTarget.initialCitationId,
            }
            : null;
    const phoneResearch = phoneCiteTarget && phoneCiteTarget.fact !== attachFact
        ? familyResearchSubject(details, phoneCiteTarget.fact.factTable, phoneCiteTarget.fact.factId, new Date().getFullYear())
        : research;
    // A sheet that cites from inside itself (the event sheet) renders its own copy, so it nests.
    const citeSheets: CiteSheetsSlot = (target, onClose, onPending) => (
        <CiteSheets
            target={target}
            subject={ownerTitle}
            sourceNumbers={sourceNumbers}
            canCite={canEdit}
            canDelete={canDelete}
            research={target ? familyResearchSubject(details, target.fact.factTable, target.fact.factId, new Date().getFullYear()) : null}
            onClose={onClose}
            onChanged={fetchFamily}
            onPending={onPending}
        />
    );
    const role = familyRole;
    const aboutNote = biographyNote(visibleNotes(familyNotes, 'unscoped'));
    // A fact's chips. A marriage's imported MARR citations ride the family's own pin.
    const citePins = (fact: { factTable: string; factId: number }, label: string) => {
        if (fact.factTable === FACT_TABLES.FAMILY_MARRIAGE || !isFactTableValue(fact.factTable)) return null;
        const factTable = fact.factTable;
        const tables: FactTableValue[] = factTable === FACT_TABLES.FAMILIES ? [FACT_TABLES.FAMILIES, FACT_TABLES.FAMILY_MARRIAGE] : [fact.factTable];
        const cites = tables.flatMap((table) => (citationMap[`${table}:${fact.factId}`] ?? []).map((c) => ({ table, c })));
        // Viewers get no "No source" prompts on phones; chips still open the source.
        if (cites.length === 0) {
            if (role === 'viewer' || !citationsReady) return null;
            return <Cite empty factLabel={label} onClick={() => setAttachTarget({ factTable, factId: fact.factId, factLabel: label, initialView: 'add' })} />;
        }
        return (
            <>
                {tables.map((table) => {
                    const own = citationMap[`${table}:${fact.factId}`] ?? [];
                    return chipCitations(own, sourceNumbers).map((c) => (
                        <Cite key={`${table}:${c.Id}`} n={sourceNumbers.get(c.SourceId)} sourceTitle={c.sourceTitle ?? undefined}
                            onClick={(anchor) => setCitationPreview({ anchor, citation: c, fact: { factTable: table, factId: fact.factId, label, value: label, citations: own } })} />
                    ));
                })}
            </>
        );
    };
    const others: PhoneOtherPartnerships[] = [
        { slot: 'partner1' as const, partner: partner1, families: partner1Families },
        { slot: 'partner2' as const, partner: partner2, families: partner2Families },
    ].flatMap(({ slot, partner, families }) => (partner && families
        ? [{ slot, partner, spouses: families.spouses.filter((s) => s.family.Id !== family.Id) }]
        : []));
    const phonePage = (
        <MobileFamilyPage
            trailRow={<PhoneTrailRow trail={trail} />}
            onMerge={role === 'editor' ? () => setMergeFlow({ otherId: null }) : undefined}
            data={{ family, partner1: partner1 ?? null, partner2: partner2 ?? null, children, events: details.events ?? [], childAdoptions: details.childAdoptions ?? [] }}
            others={others}
            facts={familyCitationFacts}
            sourceNumbers={sourceNumbers}
            marks={marks}
            treeId={activeTreeId}
            role={role}
            language={language}
            active={phoneCites}
            citePins={citePins}
            citeSheets={citeSheets}
            onCite={(fact, label) => {
                if (isFactTableValue(fact.factTable)) setAttachTarget({ factTable: fact.factTable, factId: fact.factId, factLabel: label, initialView: 'add' });
            }}
            onChanged={fetchFamily}
        />
    );

    return (
        <>
            <PageShell variant="detail" topBar={phonePage} contentClassName="max-md:hidden">

                {error && (
                    <InlineDataError
                        message={error}
                        retryLabel={tCommon('retry')}
                        onRetry={fetchFamily}
                        className="mb-5"
                    />
                )}

                {/* The v1.1 board (#119, B without a family photo): the band with the
                    split partner portrait and About this family beside it. */}
                <FamilyCover
                    trail={<SessionTrail trail={trail} />}
                    familyId={family.Id}
                    type={familyType}
                    partner1={partner1 ?? null}
                    partner2={partner2 ?? null}
                    began={began || null}
                    ended={ended || null}
                    place={family.MarriagePlace ?? null}
                    about={aboutNote}
                    photo={details.photo ?? null}
                    treeId={activeTreeId}
                    role={role}
                    run={run}
                    writes={writes}
                    onEditFamily={() => setEditingHero(true)}
                    onMerge={() => setMergeFlow({ otherId: null })}
                />

                <FamilyTypeDialog open={editingHero} type={(family.Type ?? 'Unknown') as FamilyType} onSave={writes.setType} onClose={() => setEditingHero(false)} />

                {[partner1Error && { msg: partner1Error, retry: retryPartner1 }, partner2Error && { msg: partner2Error, retry: retryPartner2 }, citationError && { msg: citationError, retry: retryCitations }]
                    .filter((e): e is { msg: string; retry: () => Promise<void> } => Boolean(e))
                    .map((e, i) => <InlineDataError key={i} message={e.msg} retryLabel={tCommon('retry')} onRetry={e.retry} className="mt-4" />)}

                <div>
                <DetailBody
                    divided
                    sheet
                    ruled
                    index={[
                        { id: 'life-together', label: t('life_together') },
                        { id: 'media', label: t('section_media'), empty: mediaEmpty },
                        { id: 'notes', label: t('section_notes'), empty: notesEmpty },
                        { id: 'sources', label: t('section_sources'), empty: sourcesEmpty },
                    ]}
                    rail={(
                        <FamilyRail
                            family={family}
                            partner1={partner1 ?? null}
                            partner2={partner2 ?? null}
                            partner1Families={partner1Families}
                            partner2Families={partner2Families}
                            childList={children}
                            places={[
                                { place: family.MarriagePlace, placeId: family.MarriagePlaceId, title: t(partnershipKindKey(familyType)), date: family.MarriageDate },
                                ...(details.events ?? []).map((e) => ({ place: e.Place, placeId: e.PlaceId, title: familyEventLabel(e.Type, tEvent), date: e.Date })),
                                ...children.map((c) => ({ place: c.BirthPlace, placeId: c.BirthPlaceId, title: `${t('birth_label')} · ${childFirstName(c)}`, date: c.BirthDate })),
                            ]}
                            placeCoords={placeCoords}
                            treeId={activeTreeId}
                            canEdit={canEdit}
                            canDelete={canDelete}
                            onChanged={fetchFamily}
                            writes={writes}
                            mergePrompt={mergePrompt ? (
                                <FamilyMergePromptCard candidate={mergePrompt} partners={[partner1, partner2].filter((p): p is NonNullable<typeof p> => !!p)}
                                    onMerge={() => setMergeFlow({ otherId: mergePrompt.Id })} />
                            ) : undefined}
                        />
                    )}
                >
                    <section id="life-together" aria-labelledby="life-together-title">
                        <SectionHeader
                            level="label"
                            headingId="life-together-title"
                            title={t('life_together')}
                            // The dates to check stay beside Add event (#157).
                            action={(marks.open.length > 0 || addEventShown) ? (
                                <>
                                    {marks.open.length > 0 && <GuardedLink className="ledger-flag" href={`/data-checks?family=${family.Id}`}>{tChecks('flag_count', { count: marks.open.length })}</GuardedLink>}
                                    {addEventShown && <SectionAdd ref={eventOpeners.ref('head')} label={t('detail_add_event')} onClick={() => openAddEvent('head')} />}
                                </>
                            ) : undefined}
                        />
                        <FamilyTimeline
                            family={{ ...family, events: details.events, marriageMedia: details.marriageMedia, childAdoptions: details.childAdoptions }}
                            childList={children}
                            partners={[partner1, partner2]}
                            relevantPersonIds={relevantPersonIds}
                            citationMap={citationMap}
                            sourceNumbers={sourceNumbers}
                            canEdit={canEdit}
                            canDelete={canDelete}
                            isOpen={isOpen}
                            toggle={toggle}
                            earlierPartner={earlierPartner}
                            marks={marks}
                            run={run}
                            onRecordEnd={() => { eventOpeners.opened('head'); setNewEventType('DIV'); setShowInlineEvent(true); }}
                            addEvent={addEventShown ? { label: tKit('add_an_event'), onClick: () => openAddEvent('phantom') } : undefined}
                            addEventRef={eventOpeners.ref('phantom')}
                            onCitationClick={(factTable, factId, factLabel, citation, anchor) => {
                                const fact = familyCitationFacts.find(f => f.factTable === factTable && f.factId === factId)
                                    ?? describeCitationFact(citationMap, factTable, factId, factLabel, factLabel);
                                if (citation && anchor) setCitationPreview({ fact, citation, anchor });
                                // A viewer's pin opens Search records, which only reads (#1028).
                                else if (citationsReady) setAttachTarget({ factTable, factId, factLabel, initialView: canEdit ? 'add' : 'search' });
                            }}
                            onChanged={fetchFamily}
                            footer={canEdit && showInlineEvent && (
                                <div className="pt-3">
                                    <InlineEventEditor
                                        target={{ kind: 'family', familyId: parseInt(familyId, 10) }}
                                        defaultType={newEventType}
                                        relevantPersonIds={relevantPersonIds}
                                        onCancel={() => { setShowInlineEvent(false); setNewEventType(undefined); }}
                                        onRefresh={fetchFamily}
                                        onSaved={() => {
                                            setShowInlineEvent(false);
                                            setNewEventType(undefined);
                                            fetchFamily();
                                        }}
                                    />
                                </div>
                            )}
                        />
                    </section>

                    {/* The phone page loads its own notes and media, so hidden desktop
                        copies would only ask for them a second time (#1270). */}
                    {!phoneCites && (
                        <>
                            {/* The cards stay mounted when their section is one empty line (#157):
                                they own the section's load and its add panel. */}
                            <section id="media" aria-labelledby="media-title" className={cx(mediaEmpty && 'is-empty')}>
                                {mediaEmpty
                                    ? <SectionEmpty headingId="media-title" title={t('section_media')} action={addMedia}>{tDesk('none_yet')}</SectionEmpty>
                                    : <SectionHeader level="label" headingId="media-title" title={t('section_media')} count={mediaCount ?? undefined} action={addMedia} />}
                                <OwnerMediaCard
                                    addRow={false}
                                    addRequest={mediaAddRequest}
                                    look="strip"
                                    ownerTable="Families"
                                    ownerId={family.Id}
                                    treeId={activeTreeId}
                                    canEdit={canEdit}
                                    canDelete={canDelete}
                                    relevantPersonIds={relevantPersonIds}
                                    onCount={setMediaCount}
                                    familyPhoto={{ run }}
                                    // Undo of a family photo choice reloads the page through run;
                                    // the list reloads with it, and a removed or deleted photo
                                    // reloads the cover.
                                    refreshKey={notesRefresh}
                                    onChanged={() => { void fetchFamily(); }}
                                />
                            </section>

                            <section id="notes" aria-labelledby="notes-title" className={cx(notesEmpty && 'is-empty')}>
                                {notesEmpty
                                    ? <SectionEmpty headingId="notes-title" title={t('section_notes')} action={addNote}>{tDesk('none_yet')}</SectionEmpty>
                                    : <SectionHeader level="label" headingId="notes-title" title={t('section_notes')} count={noteCount || undefined} action={addNote} />}
                                <OwnerNotesCard
                                    addRow={false}
                                    addRequest={notesAddRequest}
                                    onAddingChange={setNotesAdding}
                                    // Flush with the heading, sentence-case labels, like the person page (fix 12).
                                    look="plain"
                                    ownerTable="Families"
                                    ownerId={family.Id}
                                    treeId={activeTreeId}
                                    canEdit={canEdit}
                                    canDelete={canDelete}
                                    // The lead note is About this family, beside the portrait.
                                    showPreferred={false}
                                    refreshKey={notesRefresh}
                                    onNotesChange={(notes) => { setNoteCount(notes.length); setFamilyNotes(notes); setNotesLoaded(true); }}
                                />
                            </section>
                        </>
                    )}

                    <SourcesSection facts={familyCitationFacts} title={t('detail_sources_cited')}
                        treeId={activeTreeId} canEdit={canEdit} canDelete={canDelete} onChanged={() => { void fetchFamily(); }} />
                </DetailBody>
                </div>
            </PageShell>

            <FamilyMergeFlow open={mergeFlow !== null} otherId={mergeFlow?.otherId ?? null} treeId={activeTreeId}
                family={{ Id: family.Id, partners: [partner1, partner2].filter((p): p is NonNullable<typeof p> => !!p) }}
                onClose={() => setMergeFlow(null)}
                onMerged={(keptId) => {
                    setMergeFlow(null);
                    if (keptId !== family.Id) router.replace(`/families/view?id=${keptId}`);
                    else void fetchFamily();
                }} />

            {phoneCites && (
                <CiteSheets
                    target={phoneCiteTarget}
                    subject={ownerTitle}
                    sourceNumbers={sourceNumbers}
                    canCite={canEdit}
                    canDelete={canDelete}
                    research={phoneResearch}
                    onClose={() => { setAttachTarget(null); setCitationPreview(null); }}
                    onChanged={fetchFamily}
                />
            )}

            {!phoneCites && attachTarget && (canEdit || (attachTarget.initialView === 'search' && research)) && citationsReady && attachFact && (
                <CitationDrawer
                    title={ownerTitle}
                    fact={attachFact}
                    canDetach={canDelete}
                    sourceNumbers={sourceNumbers}
                    canCite={canEdit}
                    research={research}
                    initialCitationId={attachTarget.initialCitationId}
                    initialView={attachTarget.initialView}
                    onClose={() => setAttachTarget(null)}
                    onChanged={fetchFamily}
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
                        setAttachTarget({ factTable: previewTarget.fact.factTable, factId: previewTarget.fact.factId, factLabel: previewTarget.fact.label, initialCitationId: citation.Id, initialView: 'editor' });
                    }}
                />
            )}

        </>
    );
}
