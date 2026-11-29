/** @vitest-environment happy-dom */
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { TrailStep } from '@/lib/trail/sessionTrail';

vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => true, default: () => true }));

import { PhoneTrailRow, SessionTrail } from '@/app/components/trail/SessionTrail';
import { useSessionTrail, writeTrailEnabled } from '@/app/components/trail/useSessionTrail';

const steps = (n: number): TrailStep[] => Array.from({ length: n }, (_, i) => ({ type: i % 2 ? 'family' : 'person', key: String(i + 1), label: `Step ${i + 1}` }));
const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('SessionTrail (#26)', () => {
  beforeEach(() => { localStorage.clear(); });

  it('renders nothing for a one-step trail', () => {
    const { container } = wrap(<SessionTrail trail={steps(1)} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('is a labelled list of links ending on the current page', () => {
    wrap(<SessionTrail trail={steps(3)} />);
    const nav = screen.getByRole('navigation', { name: 'Your path' });
    expect(within(nav).getByRole('link', { name: 'Step 1' })).toHaveAttribute('href', '/people/view?id=1');
    expect(within(nav).getByRole('link', { name: 'Step 2' })).toHaveAttribute('href', '/families/view?id=2');
    expect(within(nav).getByText('Step 3')).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByRole('link', { name: 'Step 3' })).toBeNull();
  });

  it('folds all but the last four steps into "…", which expands them', () => {
    wrap(<SessionTrail trail={steps(6)} />);
    expect(screen.queryByText('Step 2')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 earlier steps' }));
    expect(screen.getByRole('link', { name: 'Step 1' })).toBeInTheDocument();
  });

  it('shows a deleted step as text, not a link', () => {
    const t = steps(3);
    t[0] = { ...t[0], gone: true };
    wrap(<SessionTrail trail={t} />);
    expect(screen.queryByRole('link', { name: /Step 1/ })).toBeNull();
    expect(screen.getByText('Step 1')).toBeInTheDocument();
  });

  it('follows the Options switch', () => {
    wrap(<SessionTrail trail={steps(3)} />);
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    act(() => writeTrailEnabled(false));
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('PhoneTrailRow (#26)', () => {
  beforeEach(() => { localStorage.clear(); });

  it('names the previous step and the count, and opens the whole path', () => {
    wrap(<PhoneTrailRow trail={steps(3)} />);
    const row = screen.getByRole('button', { name: 'Your path, 3 steps. Previous: Step 2' });
    fireEvent.click(row);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('link', { name: /Step 1/ })).toHaveAttribute('href', '/people/view?id=1');
    expect(within(dialog).getByText('Here')).toBeInTheDocument();
  });
});

describe('useSessionTrail arrivals (#26)', () => {
  beforeEach(() => { sessionStorage.clear(); });

  function Page({ step }: { step: TrailStep }) {
    const trail = useSessionTrail(step);
    return (
      <main data-page-shell="detail">
        <a href="/people/view?id=2" onClick={(e) => e.preventDefault()}>to Ivy</a>
        <output>{trail.map((s) => s.label).join(' › ')}</output>
      </main>
    );
  }
  const mara: TrailStep = { type: 'person', key: '1', label: 'Mara' };
  const ivy: TrailStep = { type: 'person', key: '2', label: 'Ivy' };

  it('grows after a link on the page is followed, and starts again otherwise', () => {
    const { rerender } = render(<Page step={mara} />);
    fireEvent.click(screen.getByRole('link', { name: 'to Ivy' }));
    rerender(<Page step={ivy} />);
    expect(screen.getByRole('status')).toHaveTextContent('Mara › Ivy');
    rerender(<Page step={mara} />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Mara$/);
  });
});
