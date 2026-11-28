/** @vitest-environment happy-dom */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { PeopleFiltersPopover } from '@/app/people/PeopleFiltersPopover';

const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('People Filters popover (#312)', () => {
  it('counts active filters, applies a pick at once and closes on Escape', () => {
    const onParents = vi.fn();
    const onSex = vi.fn();
    wrap(<PeopleFiltersPopover count={2} surname="Arbor" surnames={[['Arbor', 4], ['Hale', 2]]} onSurname={vi.fn()}
      sex={null} sexes={['M', 'F']} onSex={onSex}
      tri={[{ key: 'parents', label: 'Parents', state: 'off', onChange: onParents }]} />);
    const button = screen.getByRole('button', { name: /Filters/ });
    expect(within(button).getByLabelText('2 filters on')).toBeInTheDocument();
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Filters' });
    fireEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Parents' })).getByRole('radio', { name: 'Has' }));
    expect(onParents).toHaveBeenCalledWith('yes');
    fireEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Sex' })).getByRole('radio', { name: 'Female' }));
    expect(onSex).toHaveBeenCalledWith('F');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('leaves out the sex row when the tree has fewer than two', () => {
    wrap(<PeopleFiltersPopover count={0} surname={null} surnames={[]} onSurname={vi.fn()} sex={null} sexes={['M']} onSex={vi.fn()} tri={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(screen.queryByRole('radiogroup', { name: 'Sex' })).toBeNull();
  });
});
