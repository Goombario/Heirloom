'use client';

import { prefetchCase } from '@/app/cases/view/caseCache';
import StorageNotice from '@/app/components/backup/StorageNotice';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import GuardedLink from '@/app/components/GuardedLink';
import PersonAvatar from '@/app/components/PersonAvatar';
import ProfileImage from '@/app/components/ProfileImage';
import { prefetchPerson } from '@/app/people/view/personCache';
import { ActionLink, Button, CoverBand, DetailBody, DetailRail, Lifespan, OpenInTreeRow, SectionHeader, TileLink, cx } from '@/app/components/ui';
import { useActiveTreeName } from '@/app/hooks/useActiveTreeName';
import { useTimestamp } from '@/app/hooks/useTimestamp';
import type { LoadPhase } from '@/app/components/useLoadPhase';
import { SettingUpLine } from './SettingUpLine';
import { loggedEntryText } from '@/app/cases/view/case-detail-helpers';
import type { CardPerson, DashboardData, OpenCase, RecentPerson, ResumedPerson } from '@/lib/data/types';
import type { NextStep } from '@/lib/db/queries/home';
import { EVENT_TYPES, getEventDisplayType } from '@/lib/db/schema';
import { sortYearLabel } from '@/lib/date-utils';
import { livingStatus } from '@/lib/living';
import { placeHref } from '@/lib/places/place-key';
import { prefetchPlaceDetail } from '@/lib/places/prefetch';
import { ArrowUpRight, Check, Clock, FolderSearch, MapPin, Plus, RotateCcw, Upload, UserRound, Users } from '@/lib/icons';
import { avatarClass } from '@/lib/utils/avatar';
import { getInitials } from '@/lib/utils/initials';
import { displayFullName } from '@/lib/utils/names';
import { useChangeLine, useChangeParts } from './useChangeLine';
import { useCountUp } from '@/app/hooks/useCountUp';
import { openQuickAdd } from '@/app/components/QuickAddHost';
import { intentProps, warmWhenIdle } from '@/app/components/intent';

/*
 * The desktop home (#53, locked 2026-10-31): a cover band with the tree's name and
 * span, the pick-up card with its Next steps, then Recently edited and Research
 * beside a rail of Quick add, Needs attention and Where they lived. Built from the
 * #55 kit. Phones get `MobileHome`, chosen with CSS.
 */

export interface DesktopHomeProps {
    data: DashboardData | null;
    phase: LoadPhase;
    /** A first visit is creating the database; the loading meta line says so. */
    settingUp?: boolean;
    datesToCheck: number;
    duplicates: number;
    /** Editors and contributors. Viewers get no Next steps, Quick add or data-check rows. */
    canEdit: boolean;
    /** Owners and editors: a new tree offers Restore a backup. */
    canRestore: boolean;
    treeId: number | null;
}

/**
 * Where a step opens on the person page. The v1.1 person page (#49) gives its
 * rows these ids; until then the link opens the person.
 */
function stepHref(personId: number, step: NextStep): string {
    const base = `/people/view?id=${personId}`;
    switch (step.kind) {
        case 'birth_date': case 'birth_place': return `${base}#birth`;
        case 'death_date': case 'death_place': return `${base}#death`;
        case 'source': return step.fact === 'event' ? `${base}#event-${step.eventId}` : `${base}#${step.fact}`;
        case 'parents': return `${base}#parents`;
        case 'grandparents': return `/people/view?id=${step.parentId}#parents`;
    }
}

function useStepText() {
    const t = useTranslations('home');
    const tTypes = useTranslations('eventTypes');
    const factName = (step: Extract<NextStep, { kind: 'source' }>) => {
        if (step.fact !== 'event') return tTypes(step.fact === 'birth' ? 'BIRT' : 'DEAT');
        const type = step.eventType ?? '';
        return EVENT_TYPES[type] ? tTypes(type as Parameters<typeof tTypes>[0]) : getEventDisplayType(type);
    };
    return (step: NextStep): { title: string; reason: string } => {
        switch (step.kind) {
            case 'birth_date': case 'death_date': case 'birth_place': case 'death_place':
                return { title: t(`step_${step.kind}`), reason: t(`step_${step.kind}_why`) };
            case 'source':
                return {
                    title: step.year != null ? t('step_source_year', { fact: factName(step), year: sortYearLabel(step.year) }) : t('step_source', { fact: factName(step) }),
                    reason: t('step_source_why'),
                };
            case 'parents':
                return { title: t('step_parents'), reason: t('step_parents_why') };
            case 'grandparents': {
                const who = step.parentSex === 'F' ? 'mother' : step.parentSex === 'M' ? 'father' : 'other';
                return {
                    title: t('step_grandparents', { who, name: step.parentName ?? '' }),
                    reason: t('step_grandparents_why', { name: step.parentName ?? t('step_this_parent') }),
                };
            }
        }
    };
}

export function DesktopHome({ data, phase, settingUp = false, datesToCheck, duplicates, canEdit, canRestore, treeId }: DesktopHomeProps) {
    const t = useTranslations('home');
    const router = useRouter();
    const treeName = useActiveTreeName();
    const stats = data?.stats;
    const ready = phase === 'ready' && data != null;
    const firstRun = stats?.people === 0;
    const span = data?.yearSpan;
    // The band's counts count up the first time this tab shows them (#20).
    const people = useCountUp(stats?.people ?? 0, `home-count:${treeId}:people`, ready);
    const families = useCountUp(stats?.families ?? 0, `home-count:${treeId}:families`, ready);
    const resumed = data?.resumedPerson ?? null;
    // Nothing edited yet: the card shows the person the tree opens at (Heirloom #127).
    const cardPerson: CardPerson | null = resumed ?? data?.startPerson ?? null;
    const portrait = usePortraitGate(ready && !firstRun ? cardPerson?.PrimaryMediaId ?? null : null);

    const band = (
        // The same short band as the list pages, so Home's header matches their
        // height and title size.
        <CoverBand
            variant="short"
            eyebrow={firstRun ? t('mobile_new_tree') : t('mobile_your_tree')}
            title={firstRun ? t('welcome_first_run') : treeName}
            meta={firstRun ? (canEdit ? t('first_run_band_meta') : undefined) : ready && stats ? (
                t.rich(span?.first != null && span.last != null ? 'desk_counts_span' : 'desk_counts', {
                    people,
                    families,
                    first: span?.first != null ? sortYearLabel(span.first) : '',
                    last: span?.last != null ? sortYearLabel(span.last) : '',
                    y: (chunks) => <span className="date-mono">{chunks}</span>,
                })
            ) : settingUp ? <SettingUpLine /> : <span className="skeleton inline-block w-48 h-3 rounded-[4px] align-middle opacity-40" aria-hidden="true" />}
        />
    );

    if (firstRun) {
        return (
            <div className="desktop-home grid">
                {band}
                <StorageNotice placement="desktop" />
                {canEdit ? (
                    <FirstRunPaths canRestore={canRestore} onGo={(href) => router.push(href)} />
                ) : (
                    <div className="mt-6">
                        <QuietBox icon={<UserRound className="w-4 h-4" />} title={t('first_run_viewer_title')} message={t('first_run_viewer_body')} />
                    </div>
                )}
            </div>
        );
    }

    const rail = (
        <DetailRail look="open">
            {canEdit && <QuickAdd />}
            <NeedsAttention treeId={treeId} canEdit={canEdit} datesToCheck={datesToCheck} duplicates={duplicates} cases={stats?.casesInProgress ?? 0} ready={ready} />
            {ready && <WhereTheyLived data={data} treeId={treeId} />}
        </DetailRail>
    );

    return (
        <div className="desktop-home grid">
            {band}
            <StorageNotice placement="desktop" />
            {(phase === 'loading' || (ready && cardPerson && !portrait.shown)) && <PickUpSkeleton />}
            {ready && cardPerson && (
                // Mounted (and loading its photo) behind the skeleton until the portrait
                // paints, so a cold load never shows the initials placeholder first.
                <div className={portrait.shown ? undefined : 'pointer-events-none invisible absolute'} aria-hidden={portrait.shown ? undefined : true}>
                    <PickUp person={cardPerson} lastChange={resumed?.lastChange ?? null} treeId={treeId} viewer={!canEdit} onPortraitSettled={portrait.settle} />
                </div>
            )}
            {/* The person page's cream sheet behind the main column (#131). */}
            <DetailBody divided sheet rail={rail}>
                <RecentlyEdited people={data?.recentPeople ?? []} treeId={treeId} canEdit={canEdit} loading={phase === 'loading'} />
                <Research cases={data?.openCases ?? []} loading={phase === 'loading'} canEdit={canEdit} treeId={treeId} />
            </DetailBody>
        </div>
    );
}

// Longest the Pick up card waits behind its skeleton for the portrait, so a slow
// or stuck photo read never holds the card back.
const PORTRAIT_WAIT_MS = 800;

/** Whether the Pick up card may show: its portrait painted, failed, or took too long. */
function usePortraitGate(mediaId: number | null) {
    const [settledFor, setSettledFor] = useState<number | null>(null);
    const settle = useCallback(() => setSettledFor(mediaId), [mediaId]);
    useEffect(() => {
        if (mediaId == null) return;
        const timer = setTimeout(() => setSettledFor(mediaId), PORTRAIT_WAIT_MS);
        return () => clearTimeout(timer);
    }, [mediaId]);
    return { shown: mediaId == null || settledFor === mediaId, settle };
}

function Portrait({ person, treeId, onSettled }: { person: CardPerson; treeId: number | null; onSettled: () => void }) {
    return (
        <span className={cx('relative grid place-items-center w-[240px] h-[180px] shrink-0 rounded-card overflow-hidden', avatarClass(person.Sex))}>
            <span aria-hidden="true" className="serif text-4xl text-[color:var(--color-on-media)] opacity-70">{getInitials(person.FirstName, person.LastName)}</span>
            {person.PrimaryMediaId && (
                <span className="absolute inset-0">
                    <ProfileImage mediaId={person.PrimaryMediaId} treeId={treeId} alt=""
                        focalX={person.FocalX ?? 50} focalY={person.FocalY ?? 50} focalRadius={person.FocalRadius ?? null}
                        regionW={person.RegionW} regionH={person.RegionH}
                        containerWidth={240} containerHeight={180} circular={false} loading="eager" onSettled={onSettled} />
                </span>
            )}
        </span>
    );
}

/**
 * "Pick up where you left off": one white card, with "Next for <name>" in its tinted
 * right column. With no `lastChange` (nothing edited yet) it shows the tree's
 * starting person with the same wording and no change line.
 */
function PickUp({ person, lastChange, treeId, viewer, onPortraitSettled }: { person: CardPerson; lastChange: ResumedPerson['lastChange'] | null; treeId: number | null; viewer: boolean; onPortraitSettled: () => void }) {
    const t = useTranslations('home');
    // The pick-up person is the likeliest next click on the home page: warm their
    // page once the home has settled, with no hover needed.
    useEffect(() => warmWhenIdle(() => prefetchPerson(person.Id, treeId)), [person.Id, treeId]);
    const changeLine = useChangeLine();
    const stepText = useStepText();
    const name = displayFullName(person) || lastChange?.EntityLabel || t('person_fallback', { id: person.Id });
    const first = person.EffectiveFirstName || person.FirstName || name;
    const href = `/people/view?id=${person.Id}`;
    const { steps } = person.nextSteps;
    const showSteps = !viewer && steps.length > 0;
    return (
        <section aria-labelledby="home-pickup" className={cx('pick-up mb-7 grid overflow-hidden rounded-panel border border-border bg-card shadow-card', showSteps && 'min-[1100px]:grid-cols-[minmax(0,1fr)_340px]')}>
            <div className="flex flex-wrap items-start gap-6 p-6">
                {/* The portrait repeats the name link, so it leaves the tab order. */}
                <GuardedLink href={href} tabIndex={-1} aria-hidden="true" className="hover-lift shrink-0 rounded-card">
                    <Portrait person={person} treeId={treeId} onSettled={onPortraitSettled} />
                </GuardedLink>
                <div className="grid min-w-[220px] flex-1 content-start gap-1.5">
                    <span className="eyebrow" id="home-pickup">{viewer && lastChange ? t('mobile_last_updated') : t('mobile_pick_up')}</span>
                    <h2 className="m-0">
                        <GuardedLink href={href} className="serif inline-flex items-baseline gap-1 text-2xl font-semibold leading-tight text-text no-underline hover:underline focus-ring rounded-sm">
                            {name}<ArrowUpRight className="w-5 h-5 shrink-0 self-center text-text-muted" aria-hidden="true" />
                        </GuardedLink>
                    </h2>
                    {(person.BirthDate || person.DeathDate) && (
                        <Lifespan birth={person.BirthDate} death={person.DeathDate} status={livingStatus(person)} tone="evidence" className="text-sm" />
                    )}
                    {lastChange && <span className="text-sm text-text-secondary">{changeLine(lastChange, person)}</span>}
                    <OpenInTreeRow personId={person.Id} firstName={first} className="mt-3 max-w-[360px]" />
                </div>
            </div>
            {showSteps && (
                <div className="next-steps grid content-start gap-1 border-l border-border-light bg-card-alt p-5">
                    <h3 className="m-0 pb-1 eyebrow">{t('next_for', { name: first })}</h3>
                    <ul className="m-0 grid list-none p-0">
                        {steps.map((step, i) => {
                            const { title, reason } = stepText(step);
                            return (
                                <li key={i}>
                                    <GuardedLink href={stepHref(person.Id, step)}
                                        className="flex items-start gap-2 border-t border-border-light px-1 py-3 text-text no-underline transition-colors hover:bg-hover-surface focus-ring">
                                        <span className="grid min-w-0 flex-1 gap-0.5">
                                            <span className="text-sm font-medium">{title}</span>
                                            <span className="text-meta text-text-muted">{reason}</span>
                                        </span>
                                        <ArrowUpRight className="mt-0.5 w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
                                    </GuardedLink>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </section>
    );
}

function PickUpSkeleton() {
    return (
        <div aria-busy="true" className="mb-7 flex gap-6 rounded-panel border border-border bg-card p-6">
            <span className="skeleton w-[240px] h-[180px] rounded-card shrink-0" aria-hidden="true" />
            <span className="grid flex-1 content-start gap-2.5">
                <span className="skeleton h-3 w-[30%] rounded-[4px]" aria-hidden="true" />
                <span className="skeleton h-6 w-[55%] rounded-[6px]" aria-hidden="true" />
                <span className="skeleton h-3 w-[25%] rounded-[4px]" aria-hidden="true" />
            </span>
        </div>
    );
}

function RecentlyEdited({ people, treeId, canEdit, loading }: { people: RecentPerson[]; treeId: number | null; canEdit: boolean; loading: boolean }) {
    const t = useTranslations('home');
    const changeParts = useChangeParts();
    // An empty list keeps its section (Heirloom #127), so the page keeps its shape;
    // a lone row gets a dashed slot beside it in the two-column layout.
    return (
        <section aria-labelledby="home-recent" className="mb-10">
            <SectionHeader level="label" headingId="home-recent" title={canEdit ? t('mobile_recently_edited') : t('mobile_recently_updated')}
                action={<ActionLink href="/audit">{t('mobile_full_history')}</ActionLink>} />
            {loading ? <RowsSkeleton rows={4} /> : people.length === 0 ? (
                <QuietBox icon={<Clock className="w-4 h-4" />} title={t('quiet_recent_title')} message={t('quiet_recent_body')} />
            ) : (
                <ul className="rows-enter m-0 grid list-none gap-x-6 p-0 min-[1100px]:grid-cols-2">
                    {people.map((p) => {
                        const name = displayFullName(p) || t('person_fallback', { id: p.Id });
                        const { change, time } = changeParts(p.lastChange, p);
                        return (
                            <li key={p.Id}>
                                <GuardedLink href={`/people/view?id=${p.Id}`} onMouseEnter={() => prefetchPerson(p.Id, treeId)} onFocus={() => prefetchPerson(p.Id, treeId)}
                                    className="flex items-center gap-3 border-t border-border-light px-2 py-3 text-text no-underline transition-colors hover:bg-hover-surface focus-ring">
                                    <PersonAvatar decorative as="span" size={36} mediaId={p.PrimaryMediaId} treeId={treeId} name={name} sex={p.Sex}
                                        initials={getInitials(p.FirstName, p.LastName)} focalX={p.FocalX} focalY={p.FocalY} focalRadius={p.FocalRadius} />
                                    <span className="grid min-w-0 flex-1">
                                        <span className="serif text-md font-semibold truncate">{name}</span>
                                        <span className="text-meta text-text-muted truncate">{change}</span>
                                    </span>
                                    <span className="shrink-0 font-mono text-meta text-text-muted">{time}</span>
                                </GuardedLink>
                            </li>
                        );
                    })}
                    {canEdit && people.length === 1 && (
                        <li aria-hidden="true" className="hidden min-[1100px]:flex items-center gap-3 border-t border-dashed border-border px-2 py-3">
                            <span className="w-9 h-9 shrink-0 rounded-full border border-dashed border-border" />
                            <span className="text-meta text-text-muted">{t('quiet_recent_next')}</span>
                        </li>
                    )}
                </ul>
            )}
        </section>
    );
}

/**
 * The case card's last journal line. A researcher's note shows as a quote; a line
 * the app logged (a status change, a lead settled…) stores a code, so it reads as
 * the journal shows it, e.g. Settled lead: “Who were Ada’s parents?” (#440).
 */
function lastCommentLine(c: OpenCase, tCases: (key: string, values?: Record<string, string>) => string): ReactNode {
    const logged = c.LastCommentKind
        ? loggedEntryText({ Kind: c.LastCommentKind, Body: c.LastComment ?? '', leadIds: c.LastCommentLeadId != null ? [c.LastCommentLeadId] : [] },
            tCases, () => c.LastCommentLead)
        : null;
    return logged
        ? <span className="text-sm text-text-secondary line-clamp-2">{logged}</span>
        : <span className="serif italic text-sm text-text-secondary line-clamp-2">“{c.LastComment}”</span>;
}

function Research({ cases, loading, canEdit, treeId }: { cases: OpenCase[]; loading: boolean; canEdit: boolean; treeId: number | null }) {
    const t = useTranslations('home');
    const tCases = useTranslations('cases');
    const { activityTime } = useTimestamp();
    return (
        <section aria-labelledby="home-research">
            <SectionHeader level="label" headingId="home-research" title={t('mobile_research')} action={<ActionLink href="/cases">{t('all_cases')}</ActionLink>} />
            {loading ? <RowsSkeleton rows={2} /> : cases.length === 0 ? (
                <QuietBox icon={<FolderSearch className="w-4 h-4" />} title={t('quiet_cases_title')}
                    message={canEdit ? t('quiet_cases_body') : t('quiet_cases_body_viewer')}
                    action={canEdit ? <ButtonLink href="/cases/new">{t('new_case')}</ButtonLink> : undefined} />
            ) : (
                <ul className="rows-enter m-0 grid list-none p-0">
                    {cases.map((c) => (
                        <li key={c.Id}>
                            <GuardedLink href={`/cases/view?id=${c.Id}`} {...intentProps(() => prefetchCase(c.Id, treeId))}
                                className="grid gap-1.5 border-t border-border-light px-2 py-3.5 text-text no-underline transition-colors hover:bg-hover-surface focus-ring">
                                <span className="serif text-md font-semibold">{c.Title}</span>
                                {c.LastComment ? (
                                    <span className="flex items-start gap-2.5">
                                        <span aria-hidden="true" className="avatar-neutral grid place-items-center w-6 h-6 shrink-0 rounded-full text-xs font-semibold text-[color:var(--color-on-media)]">
                                            {getInitials(c.LastCommentAuthor ?? '', '')}
                                        </span>
                                        <span className="grid min-w-0 gap-0.5">
                                            <span className="text-meta text-text-muted">
                                                {t('comment_by', { name: c.LastCommentAuthor ?? t('someone'), time: c.LastCommentAt ? activityTime(c.LastCommentAt) : '' })}
                                            </span>
                                            {lastCommentLine(c, tCases)}
                                        </span>
                                    </span>
                                ) : (
                                    <span className="text-meta text-text-muted">{t('updated_ago', { time: activityTime(c.UpdatedAt) })}</span>
                                )}
                            </GuardedLink>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function QuickAdd() {
    const t = useTranslations('home');
    // New person and New family open over Home; a case has its own page.
    const tiles: Array<{ key: string; label: string; icon: ReactNode } & ({ href: string } | { onClick: () => void })> = [
        { key: 'person', onClick: () => openQuickAdd('person'), label: t('new_person'), icon: <UserRound className="w-[18px] h-[18px]" /> },
        { key: 'family', onClick: () => openQuickAdd('family'), label: t('new_family'), icon: <Users className="w-[18px] h-[18px]" /> },
        { key: 'case', href: '/cases/new', label: t('new_case'), icon: <FolderSearch className="w-[18px] h-[18px]" /> },
    ];
    return (
        <section aria-labelledby="home-quick-add">
            <SectionHeader level="label" as="h3" headingId="home-quick-add" title={t('quick_add')} />
            <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
                {tiles.map((tile) => (
                    <li key={tile.key} className="grid">
                        {'href' in tile
                            ? <TileLink href={tile.href} icon={tile.icon} label={tile.label} />
                            : <TileLink onClick={tile.onClick} icon={tile.icon} label={tile.label} />}
                    </li>
                ))}
            </ul>
        </section>
    );
}

function NeedsAttention({ treeId, canEdit, datesToCheck, duplicates, cases, ready }: { treeId: number | null; canEdit: boolean; datesToCheck: number; duplicates: number; cases: number; ready: boolean }) {
    const t = useTranslations('home');
    // The phone's rule: editors see the data-check rows when they have something; everyone sees cases.
    const rows = [
        canEdit && datesToCheck > 0 && { href: '/data-checks', label: t('mobile_dates_to_check'), count: datesToCheck },
        canEdit && duplicates > 0 && { href: '/people?filter=duplicates', label: t('mobile_possible_duplicates'), count: duplicates },
        { href: '/cases', label: t('cases_in_progress_title'), count: cases },
    ].filter(Boolean) as Array<{ href: string; label: string; count: number }>;
    const allClear = canEdit && ready && datesToCheck === 0 && duplicates === 0;
    return (
        <section aria-labelledby="home-attention">
            <SectionHeader level="label" as="h3" headingId="home-attention" title={canEdit ? t('mobile_needs_attention') : t('mobile_research')} />
            <ul className="m-0 grid list-none p-0">
                {allClear && (
                    <li className="flex items-center gap-2.5 border-t border-border-light px-2 py-3">
                        <span aria-hidden="true" className="grid place-items-center w-[22px] h-[22px] shrink-0 rounded-full border border-border text-text-secondary">
                            <Check className="w-3 h-3" />
                        </span>
                        <span className="grid gap-0.5">
                            <span className="text-sm font-medium">{t('all_clear')}</span>
                            <span className="text-meta text-text-muted">{t('all_clear_body')}</span>
                        </span>
                    </li>
                )}
                {rows.map((r) => (
                    <li key={r.href}>
                        <GuardedLink href={r.href}
                            className="flex items-center gap-2 border-t border-border-light px-2 py-3 text-sm text-text no-underline transition-colors hover:bg-hover-surface focus-ring">
                            <span className="min-w-0 flex-1">{r.label}</span>
                            <span className="font-mono text-sm font-medium text-text-muted">{ready ? <CountUp value={r.count} countKey={`home-count:${treeId}:${r.href}`} /> : '–'}</span>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
                        </GuardedLink>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** A stat that counts up the first time this tab shows it (#20). */
function CountUp({ value, countKey }: { value: number; countKey: string }) {
    return <>{useCountUp(value, countKey).toLocaleString()}</>;
}

function WhereTheyLived({ data, treeId }: { data: DashboardData; treeId: number | null }) {
    const t = useTranslations('home');
    const max = Math.max(...data.places.map((p) => Number(p.person_count)), 1);
    const { places, countries } = data.placeTotals;
    if (data.places.length === 0) {
        return (
            <section aria-labelledby="home-places">
                <SectionHeader level="label" as="h3" headingId="home-places" title={t('where_they_lived')} action={<ActionLink href="/places">{t('all_places')}</ActionLink>} />
                <QuietBox icon={<MapPin className="w-4 h-4" />} title={t('quiet_places_title')} message={t('quiet_places_body')} />
            </section>
        );
    }
    return (
        <section aria-labelledby="home-places">
            <SectionHeader level="label" as="h3" headingId="home-places" title={t('where_they_lived')} action={<ActionLink href="/places">{t('all_places')}</ActionLink>} />
            <ul className="m-0 grid list-none gap-1.5 p-0">
                {data.places.map((p) => {
                    const count = Number(p.person_count);
                    return (
                        <li key={p.place_id}>
                            <GuardedLink href={placeHref({ id: p.place_id, name: p.place_name })}
                                {...intentProps(() => void prefetchPlaceDetail(p.place_id, treeId))}
                                className="grid gap-1 rounded-btn px-2 py-1.5 -mx-2 text-text no-underline transition-colors hover:bg-hover-surface focus-ring">
                                <span className="flex items-baseline gap-2">
                                    <span className="min-w-0 flex-1 truncate text-sm" title={p.place_name}>
                                        {p.place_name.split(',')[0]}
                                        {p.country && p.country !== p.place_name.split(',')[0] && <>{' '}<span className="ml-1 text-meta text-text-muted">{p.country}</span></>}
                                    </span>
                                    <span className="font-mono text-meta text-text-secondary" aria-label={t('records_count', { count })}>{count.toLocaleString()}</span>
                                </span>
                                <span aria-hidden="true" className="h-[3px] rounded-full bg-border-light">
                                    <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(4, (count / max) * 100)}%` }} />
                                </span>
                            </GuardedLink>
                        </li>
                    );
                })}
            </ul>
            <p className="m-0 mt-2.5 text-meta text-text-muted">
                {countries > 0 ? t('places_foot', { places, countries }) : t('places_foot_no_countries', { places })}
            </p>
        </section>
    );
}

function RowsSkeleton({ rows }: { rows: number }) {
    return (
        <div aria-busy="true" className="grid gap-3">
            {Array.from({ length: rows }).map((_, i) => (
                <span key={i} className="flex items-center gap-3">
                    <span className="skeleton w-9 h-9 rounded-full shrink-0" aria-hidden="true" />
                    <span className="grid flex-1 gap-1.5">
                        <span className="skeleton h-[13px] rounded-[4px]" style={{ width: `${55 - i * 6}%` }} aria-hidden="true" />
                        <span className="skeleton h-[11px] rounded-[4px]" style={{ width: `${34 - i * 3}%` }} aria-hidden="true" />
                    </span>
                </span>
            ))}
        </div>
    );
}

/** A section with nothing to show (Heirloom #127): a dashed box that says what goes here. */
function QuietBox({ icon, title, message, action }: { icon: ReactNode; title: string; message: string; action?: ReactNode }) {
    return (
        <div className="quiet-box flex flex-wrap items-start gap-3.5 rounded-card border border-dashed border-border px-[18px] py-4">
            <span aria-hidden="true" className="grid place-items-center w-8 h-8 shrink-0 rounded-btn border border-border text-text-secondary">{icon}</span>
            <span className="grid min-w-[180px] flex-1 gap-0.5">
                <span className="text-sm font-semibold">{title}</span>
                <span className="text-meta text-text-muted">{message}</span>
            </span>
            {action}
        </div>
    );
}

/** A small outline button that navigates. */
function ButtonLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <GuardedLink href={href}
            className="inline-flex items-center h-8 shrink-0 rounded-btn border border-border bg-card px-3 text-sm font-medium text-text no-underline transition-colors hover:bg-hover-surface focus-ring">
            {children}
        </GuardedLink>
    );
}

/** A brand-new tree's three ways in (Heirloom #127, board D1): one card, one column each. */
function FirstRunPaths({ canRestore, onGo }: { canRestore: boolean; onGo: (href: string) => void }) {
    const t = useTranslations('home');
    // bg-card keeps the tile and button edges visible on the tinted Restore column in dark mode.
    const icon = 'grid place-items-center w-11 h-11 rounded-btn border border-border bg-card text-text-secondary';
    const col = 'grid content-start gap-2.5 p-6 border-border-light';
    return (
        <section aria-label={t('first_run_ways')}
            className={cx('first-run mt-6 grid overflow-hidden rounded-panel border border-border bg-card shadow-card', canRestore ? 'min-[900px]:grid-cols-3' : 'min-[900px]:grid-cols-2')}>
            <div className={col}>
                <span aria-hidden="true" className={icon}><Upload className="w-5 h-5" /></span>
                <h2 className="m-0 serif text-lg font-semibold">{t('first_run_import_title')}</h2>
                <p className="m-0 text-sm text-text-secondary">{t('first_run_import_body')}</p>
                <div className="pt-2">
                    <Button variant="primary" icon={<Upload className="w-4 h-4" aria-hidden="true" />} onClick={() => onGo('/import-export?job=add')}>{t('import_gedcom')}</Button>
                </div>
            </div>
            <div className={cx(col, 'border-t min-[900px]:border-t-0 min-[900px]:border-l')}>
                <span aria-hidden="true" className={icon}><UserRound className="w-5 h-5" /></span>
                <h2 className="m-0 serif text-lg font-semibold">{t('first_run_person_title')}</h2>
                <p className="m-0 text-sm text-text-secondary">{t('first_run_person_body')}</p>
                <div className="pt-2">
                    <Button variant="outline" icon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => openQuickAdd('person')}>{t('add_person_short')}</Button>
                </div>
            </div>
            {canRestore && (
                <div className={cx(col, 'bg-card-alt border-t min-[900px]:border-t-0 min-[900px]:border-l')}>
                    <span aria-hidden="true" className={icon}><RotateCcw className="w-5 h-5" /></span>
                    <h2 className="m-0 serif text-lg font-semibold">{t('first_run_restore_title')}</h2>
                    <p className="m-0 text-sm text-text-secondary">{t('first_run_restore_body')}</p>
                    <div className="pt-2">
                        <span className="inline-flex rounded-btn bg-card">
                            <Button variant="outline" onClick={() => onGo('/import-export?job=restore')}>{t('first_run_restore_button')}</Button>
                        </span>
                    </div>
                </div>
            )}
        </section>
    );
}
