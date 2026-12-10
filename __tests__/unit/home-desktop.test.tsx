/** @vitest-environment happy-dom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { DashboardData, ResumedPerson } from '@/lib/data/types';
import { DesktopHome } from '@/app/components/home/DesktopHome';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/app/hooks/useActiveTreeName', () => ({ useActiveTreeName: () => 'Lindqvist family' }));
vi.mock('@/app/hooks/useTimestamp', () => ({ useTimestamp: () => ({ timestamp: (v: string) => v, activityTime: () => '2 hours ago' }) }));
// The count-up has its own test (use-count-up); here the numbers show as they are.
vi.mock('@/app/hooks/useCountUp', () => ({ useCountUp: (value: number) => value }));
vi.mock('@/app/components/GuardedLink', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
// The portrait settles only when a test says so, to drive the Pick up gate.
let settlePortrait: (() => void) | undefined;
vi.mock('@/app/components/ProfileImage', () => ({
  default: ({ onSettled }: { onSettled?: () => void }) => { settlePortrait = onSettled; return <img alt="" />; },
}));
vi.mock('@/app/components/PersonAvatar', () => ({ default: () => <span /> }));
const prefetchPerson = vi.fn();
vi.mock('@/app/people/view/personCache', () => ({ prefetchPerson: (...args: unknown[]) => prefetchPerson(...args) }));

const change = { Action: 'update', Changes: { fields: {} }, CreatedAt: '2026-11-12T10:00:00Z' };
const anna: ResumedPerson = {
  Id: 1, FirstName: 'Anna', LastName: 'Lindqvist', EffectiveFirstName: 'Anna', Nickname: null, Sex: 'F',
  BirthDate: '1868', BirthPlace: null, DeathDate: '1931', DeathPlace: null, IsDeceased: 1, PrimaryMediaId: null,
  FocalX: null, FocalY: null, FocalRadius: null, RegionW: null, RegionH: null, partnershipCount: 1, childrenCount: 2, totalFacts: 3, sourcedFacts: 1,
  nextSteps: {
    total: 5,
    steps: [
      { kind: 'death_place' },
      { kind: 'source', fact: 'event', eventId: 44, eventType: 'OCCU', year: 1891 },
      { kind: 'grandparents', parentId: 9, parentSex: 'F', parentName: 'Kristina' },
    ],
  },
  lastChange: { ...change, EntityLabel: 'Anna Lindqvist' },
};

const data: DashboardData = {
  stats: { people: 412, families: 96, events: 900, sources: 40, casesInProgress: 2 },
  openCases: [{ Id: 3, Title: 'Where did Anna live before 1891?', Status: 'in_progress', Tags: [], UpdatedAt: '2026-11-11', LastComment: 'Found her in the 1900 census.', LastCommentAt: '2026-11-12', LastCommentUserId: 1, LastCommentAuthor: 'Sam Archivist', LastCommentKind: null, LastCommentLeadId: null, LastCommentLead: null }],
  recentActivity: [],
  places: [{ place_id: 5, place_name: 'Duluth, Minnesota, USA', person_count: '12', own_count: '12', country: 'USA' }],
  placeTotals: { places: 30, countries: 4 },
  yearSpan: { first: 1702, last: 1998 },
  resumedPerson: anna,
  startPerson: null,
  recentPeople: [{ Id: 2, FirstName: 'Johan', LastName: 'Lindqvist', EffectiveFirstName: 'Johan', Nickname: null, Sex: 'M', PrimaryMediaId: null, FocalX: null, FocalY: null, FocalRadius: null, lastChange: change }],
};

const wrap = (ui: ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('DesktopHome (#53)', () => {
  it('says it is setting up while a first visit creates the database, instead of a bare skeleton', () => {
    const { rerender } = wrap(<DesktopHome data={null} phase="loading" settingUp datesToCheck={0} duplicates={0} canEdit canRestore treeId={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Setting up on this device…');
    rerender(<NextIntlClientProvider locale="en" messages={en}><DesktopHome data={null} phase="loading" datesToCheck={0} duplicates={0} canEdit canRestore treeId={null} /></NextIntlClientProvider>);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('names the tree with its counts and years in the band', () => {
    wrap(<DesktopHome data={data} phase="ready" datesToCheck={7} duplicates={3} canEdit canRestore treeId={1} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Lindqvist family' })).toBeInTheDocument();
    expect(screen.getByText(/412 people · 96 families/)).toHaveTextContent('1702–1998');
  });

  it('shows Next steps for editors, each leaving for the person page', () => {
    wrap(<DesktopHome data={data} phase="ready" datesToCheck={7} duplicates={3} canEdit canRestore treeId={1} />);
    const next = screen.getByRole('heading', { name: 'Next for Anna' }).closest('.next-steps')! as HTMLElement;
    expect(within(next).queryByText(/\d+ open/)).not.toBeInTheDocument();
    expect(within(next).getByRole('link', { name: /Death place/ })).toHaveAttribute('href', '/people/view?id=1#death');
    expect(within(next).getByRole('link', { name: /Source for Occupation, 1891/ })).toHaveAttribute('href', '/people/view?id=1#event-44');
    expect(within(next).getByRole('link', { name: /Mother’s parents/ })).toHaveAttribute('href', '/people/view?id=9#parents');
    expect(screen.getByRole('link', { name: /Open in tree/ })).toHaveAttribute('href', '/tree?rootId=1');
  });

  it('gives a viewer Last updated, no Next steps, no Quick add and no data-check rows', () => {
    wrap(<DesktopHome data={data} phase="ready" datesToCheck={7} duplicates={3} canEdit={false} canRestore={false} treeId={1} />);
    expect(screen.getByText('Last updated')).toBeInTheDocument();
    expect(screen.queryByText('Next for Anna')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Quick add' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Dates to check/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Cases in progress/ })).toBeInTheDocument();
  });

  it('lists recent people with the time at the right, and cases with their last comment', () => {
    wrap(<DesktopHome data={data} phase="ready" datesToCheck={7} duplicates={3} canEdit canRestore treeId={1} />);
    const johan = screen.getByRole('link', { name: /Johan Lindqvist/ });
    expect(johan).toHaveTextContent('2 hours ago');
    const kase = screen.getByRole('link', { name: /Where did Anna live/ });
    expect(kase).toHaveTextContent('Sam Archivist · 2 hours ago');
    expect(kase).toHaveTextContent('“Found her in the 1900 census.”');
    expect(screen.getByRole('link', { name: /Full history/ })).toHaveAttribute('href', '/audit');
  });

  it('reads a logged journal line as the journal does, not as its raw code (#440)', () => {
    const base = data.openCases[0];
    const logged: DashboardData = { ...data, openCases: [
      { ...base, Id: 11, Title: 'Lead case', LastComment: 'settled', LastCommentKind: 'lead', LastCommentLeadId: 4, LastCommentLead: 'Who were Anna’s parents?' },
      { ...base, Id: 12, Title: 'Unnamed lead case', LastComment: 'dropped', LastCommentKind: 'lead' },
      { ...base, Id: 13, Title: 'Status case', LastComment: 'in_progress', LastCommentKind: 'status' },
    ] };
    wrap(<DesktopHome data={logged} phase="ready" datesToCheck={7} duplicates={3} canEdit canRestore treeId={1} />);
    expect(screen.getByRole('link', { name: /Lead case/ })).toHaveTextContent('Settled lead: “Who were Anna’s parents?”');
    expect(screen.getByRole('link', { name: /Unnamed lead case/ })).toHaveTextContent('Lead dropped');
    const status = screen.getByRole('link', { name: /Status case/ });
    expect(status).toHaveTextContent('Marked in progress');
    expect(status).not.toHaveTextContent('in_progress');
  });

  it('warms a recent person\'s page on hover or focus, so the click paints at once', () => {
    prefetchPerson.mockClear();
    wrap(<DesktopHome data={data} phase="ready" datesToCheck={7} duplicates={3} canEdit canRestore treeId={1} />);
    const johan = screen.getByRole('link', { name: /Johan Lindqvist/ });
    fireEvent.mouseEnter(johan);
    expect(prefetchPerson).toHaveBeenLastCalledWith(2, 1);
    fireEvent.focus(johan);
    expect(prefetchPerson).toHaveBeenCalledTimes(2);
  });

  it('shows each place with its country and the rail foot line', () => {
    wrap(<DesktopHome data={data} phase="ready" datesToCheck={7} duplicates={3} canEdit canRestore treeId={1} />);
    // The count shows as a number; its accessible name says what it counts.
    expect(screen.getByRole('link', { name: /Duluth USA 12 records/ })).toHaveTextContent('12');
    expect(screen.getByText(/30 places in 4 countries/)).toBeInTheDocument();
  });

  it('shows the starting person with the same wording when nothing was edited (#127)', () => {
    const { lastChange: _, ...start } = anna;
    void _;
    wrap(<DesktopHome data={{ ...data, resumedPerson: null, startPerson: start }} phase="ready" datesToCheck={7} duplicates={3} canEdit canRestore treeId={1} />);
    const card = screen.getByRole('region', { name: 'Pick up where you left off' });
    expect(within(card).getByRole('link', { name: /Anna Lindqvist/ })).toHaveAttribute('href', '/people/view?id=1');
    expect(within(card).getByRole('heading', { name: 'Next for Anna' })).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/ago/);
    // A viewer sees the same wording: there is no "last update" to name.
    wrap(<DesktopHome data={{ ...data, resumedPerson: null, startPerson: start }} phase="ready" datesToCheck={0} duplicates={0} canEdit={false} canRestore={false} treeId={1} />);
    expect(screen.queryByText('Last updated')).toBeNull();
  });

  it('keeps empty sections on the page with a line about what goes there (#127)', () => {
    const quiet: DashboardData = { ...data, openCases: [], recentPeople: [], places: [], placeTotals: { places: 0, countries: 0 } };
    wrap(<DesktopHome data={quiet} phase="ready" datesToCheck={0} duplicates={0} canEdit canRestore treeId={1} />);
    expect(screen.getByRole('heading', { name: 'Recently edited' })).toBeInTheDocument();
    expect(screen.getByText('Nothing edited yet')).toBeInTheDocument();
    expect(screen.getByText('No open cases')).toBeInTheDocument();
    const research = screen.getByRole('region', { name: 'Research' });
    expect(within(research).getByRole('link', { name: 'New case' })).toHaveAttribute('href', '/cases/new');
    expect(screen.getByText('All clear')).toBeInTheDocument();
    expect(screen.getByText('No places yet')).toBeInTheDocument();
  });

  it('gives a viewer no New case button and no All clear row (#127)', () => {
    const quiet: DashboardData = { ...data, openCases: [], recentPeople: [] };
    wrap(<DesktopHome data={quiet} phase="ready" datesToCheck={0} duplicates={0} canEdit={false} canRestore={false} treeId={1} />);
    expect(screen.getByText('Editors start cases for open questions.')).toBeInTheDocument();
    expect(screen.queryAllByRole('link', { name: 'New case' })).toHaveLength(0);
    expect(screen.queryByText('All clear')).toBeNull();
  });
});

describe('DesktopHome Pick up portrait gate', () => {
  const withPhoto: DashboardData = { ...data, resumedPerson: { ...anna, PrimaryMediaId: 77 } };
  const pickUpVisible = () => screen.queryByRole('heading', { name: 'Next for Anna' }) !== null;

  it('keeps the card behind its skeleton until the portrait has painted', () => {
    wrap(<DesktopHome data={withPhoto} phase="ready" datesToCheck={0} duplicates={0} canEdit canRestore treeId={1} />);
    expect(pickUpVisible()).toBe(false);
    act(() => settlePortrait?.());
    expect(pickUpVisible()).toBe(true);
  });

  it('shows the card anyway once the portrait has taken too long', () => {
    vi.useFakeTimers();
    try {
      wrap(<DesktopHome data={withPhoto} phase="ready" datesToCheck={0} duplicates={0} canEdit canRestore treeId={1} />);
      expect(pickUpVisible()).toBe(false);
      act(() => { vi.advanceTimersByTime(800); });
      expect(pickUpVisible()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
