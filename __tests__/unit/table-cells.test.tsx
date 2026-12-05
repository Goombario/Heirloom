/** @vitest-environment happy-dom */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TablePlaceCell } from '@/app/components/ui';

describe('TablePlaceCell', () => {
  it('links a place with an id to its page', () => {
    render(<TablePlaceCell name="Bergen, Norway" placeId={42} />);
    expect(screen.getByRole('link', { name: 'Bergen, Norway' }).getAttribute('href')).toBe('/places/view?id=42');
  });

  it('shows the name as text when the place has no id', () => {
    render(<TablePlaceCell name="Somewhere" placeId={null} />);
    expect(screen.getByText('Somewhere').tagName).toBe('SPAN');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows a dash when there is no place', () => {
    render(<TablePlaceCell name={null} placeId={null} />);
    expect(screen.getByText('—')).toBeTruthy();
  });
});
