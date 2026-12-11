/** @vitest-environment happy-dom */
import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import { Select } from '@/app/components/ui/Select';

const TYPES = ['All', 'Census', 'Vital', 'Church', 'Photo'] as const;
type V = typeof TYPES[number];

function Harness({ onSelect = () => {} }: { onSelect?: (v: V) => void }) {
    const [value, setValue] = useState<V>('Vital');
    return (
        // A clipping card, like the attach-source sidebar's panel.
        <div data-testid="clip" style={{ overflow: 'hidden', height: 40 }}>
            <Select<V>
                label="Type"
                valueLabel={value}
                options={TYPES.map(v => ({ key: v, value: v, label: v }))}
                isSelected={v => v === value}
                onSelect={v => { setValue(v); onSelect(v); }}
                align="end"
            />
        </div>
    );
}

const trigger = () => screen.getByRole('button', { name: /type/i });

describe('Select', () => {
    it('portals the list out of a clipping parent and focuses the selected option', () => {
        render(<Harness />);
        fireEvent.click(trigger());
        const list = screen.getByRole('listbox', { name: 'Type' });
        expect(screen.getByTestId('clip')).not.toContainElement(list);
        expect(list.parentElement?.parentElement).toBe(document.body);
        expect(screen.getByRole('option', { name: 'Vital' })).toHaveFocus();
        expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    });

    it('walks options with the arrows and chooses one', () => {
        const onSelect = vi.fn();
        render(<Harness onSelect={onSelect} />);
        fireEvent.click(trigger());
        fireEvent.keyDown(screen.getByRole('option', { name: 'Vital' }), { key: 'ArrowDown' });
        expect(screen.getByRole('option', { name: 'Church' })).toHaveFocus();
        fireEvent.keyDown(screen.getByRole('option', { name: 'Church' }), { key: 'End' });
        expect(screen.getByRole('option', { name: 'Photo' })).toHaveFocus();
        fireEvent.click(screen.getByRole('option', { name: 'Photo' }));
        expect(onSelect).toHaveBeenCalledWith('Photo');
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
        expect(trigger()).toHaveFocus();
    });

    it('closes on Escape and Tab, returning focus to the trigger', () => {
        render(<Harness />);
        for (const key of ['Escape', 'Tab']) {
            fireEvent.click(trigger());
            fireEvent.keyDown(screen.getByRole('option', { name: 'Vital' }), { key });
            expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
            expect(trigger()).toHaveFocus();
        }
    });

    it('closes on an outside press', () => {
        render(<Harness />);
        fireEvent.click(trigger());
        fireEvent.pointerDown(document.body);
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
});
