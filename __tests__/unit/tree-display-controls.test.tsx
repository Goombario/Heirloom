/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import { TreeDisplayControls, type TreeDisplayProps } from '@/app/tree/TreeDisplayControls';

const props = (over: Partial<TreeDisplayProps> = {}): TreeDisplayProps => ({
    orientation: 'vertical', onOrientationChange: vi.fn(),
    barZoomThreshold: 0.5, onBarZoomThresholdChange: vi.fn(),
    depth: 4, maxDepth: 4, onDepthCommit: vi.fn(), showAges: false, onShowAgesChange: vi.fn(),
    showStatus: true, onShowStatusChange: vi.fn(), colorblind: false, onColorblindChange: vi.fn(),
    secondNameType: null, onSecondNameTypeChange: vi.fn(), underName: 'dates', onUnderNameChange: vi.fn(), spacing: 'normal', onSpacingChange: vi.fn(), arrangement: 'compact', onArrangementChange: vi.fn(), showGaps: true, onShowGapsChange: vi.fn(), stepFamilies: false, onStepFamiliesChange: vi.fn(), stepChildren: false, onStepChildrenChange: vi.fn(), mutePartners: false, onMutePartnersChange: vi.fn(), view: 'descendants', chart: 'tree', fanShape: 'half', onFanShapeChange: vi.fn(), fanGenerations: 5, onFanGenerationsChange: vi.fn(), fanColour: 'lines', onFanColourChange: vi.fn(), fanYears: true, onFanYearsChange: vi.fn(), fanSweep: 180, onFanSweepChange: vi.fn(), hourglassUp: 4, onHourglassUpChange: vi.fn(), hourglassDown: 2, onHourglassDownChange: vi.fn(), pedigreeGenerations: 4, onPedigreeGenerationsChange: vi.fn(), pedigreeBoxes: 'full', onPedigreeBoxesChange: vi.fn(), pedigreeNumbers: true, onPedigreeNumbersChange: vi.fn(), ...over,
});
const renderControls = (p: TreeDisplayProps) => render(
    <NextIntlClientProvider locale="en" messages={en}><TreeDisplayControls {...p} /></NextIntlClientProvider>,
);

// The rail's settings, shared with the Display sheet below lg (#936).
describe('TreeDisplayControls', () => {
    it('switches orientation and commits a new depth', () => {
        const p = props();
        renderControls(p);
        fireEvent.click(screen.getByRole('radio', { name: new RegExp(en.treeView.layout_horizontal) }));
        expect(p.onOrientationChange).toHaveBeenCalledWith('horizontal');
        const slider = screen.getByRole('slider', { name: en.treeView.depth });
        fireEvent.change(slider, { target: { value: '2' } });
        fireEvent.keyUp(slider);
        expect(p.onDepthCommit).toHaveBeenCalledWith(2);
    });

    // "Show ages" moved here from Options › Experimental (#271).
    it('toggles Show ages', () => {
        const p = props();
        renderControls(p);
        const sw = screen.getByRole('switch', { name: en.treeView.show_ages });
        expect(sw.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(sw);
        expect(p.onShowAgesChange).toHaveBeenCalledWith(true);
    });

    // The living-status mark can be hidden from the Display menu (#68).
    it('toggles Show living status, on by default', () => {
        const p = props();
        renderControls(p);
        const sw = screen.getByRole('switch', { name: en.treeView.show_living_status });
        expect(sw.getAttribute('aria-checked')).toBe('true');
        fireEvent.click(sw);
        expect(p.onShowStatusChange).toHaveBeenCalledWith(false);
    });

    // Colorblind mode moved here from Options › Tree display.
    it('toggles Colorblind mode, off by default', () => {
        const p = props();
        renderControls(p);
        const sw = screen.getByRole('switch', { name: en.treeView.colorblind_mode });
        expect(sw.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(sw);
        expect(p.onColorblindChange).toHaveBeenCalledWith(true);
    });

    // The second name line on vertical cards: None by default, then the name types.
    it('picks a Second name type, and None turns it off', () => {
        const p = props();
        const { unmount } = renderControls(p);
        const field = screen.getByRole('combobox', { name: en.treeView.second_name });
        expect(field.textContent).toContain(en.treeView.second_name_none);
        fireEvent.click(field);
        fireEvent.click(screen.getByRole('option', { name: en.personDetail.vtype_alias }));
        expect(p.onSecondNameTypeChange).toHaveBeenCalledWith('Alias');
        unmount();

        const q = props({ secondNameType: 'Alias' });
        renderControls(q);
        fireEvent.click(screen.getByRole('combobox', { name: en.treeView.second_name }));
        fireEvent.click(screen.getByRole('option', { name: en.treeView.second_name_none }));
        expect(q.onSecondNameTypeChange).toHaveBeenCalledWith(null);
    });

    // #250: Compact (today) or Even; focus has its own, and says so.
    it('picks an arrangement, with a note only in focus', () => {
        const p = props();
        const { unmount } = renderControls(p);
        const group = screen.getByRole('radiogroup', { name: en.treeView.arrangement });
        expect(screen.queryByText(en.treeView.arrangement_focus_na)).toBeNull();
        fireEvent.click(within(group).getByRole('radio', { name: en.treeView.arrangement_even }));
        expect(p.onArrangementChange).toHaveBeenCalledWith('even');
        unmount();
        renderControls(props({ view: 'focus' }));
        expect(screen.getByText(en.treeView.arrangement_focus_na)).toBeTruthy();
    });

    // #249: Tight, Normal (today's gaps) and Roomy.
    it('picks a spacing, Normal by default', () => {
        const p = props();
        renderControls(p);
        const group = screen.getByRole('radiogroup', { name: en.treeView.spacing });
        expect(within(group).getByRole('radio', { name: en.treeView.spacing_normal }).getAttribute('aria-checked')).toBe('true');
        fireEvent.click(within(group).getByRole('radio', { name: en.treeView.spacing_roomy }));
        expect(p.onSpacingChange).toHaveBeenCalledWith('roomy');
    });

    // Only ancestors charts draw empty parent slots or stubs.
    it('turns the empty parent slots off, in ancestors only', () => {
        const p = props({ view: 'ancestors' });
        renderControls(p);
        const sw = screen.getByRole('switch', { name: en.treeView.show_empty_slots });
        expect(sw.getAttribute('aria-checked')).toBe('true');
        fireEvent.click(sw);
        expect(p.onShowGapsChange).toHaveBeenCalledWith(false);
        cleanup();
        renderControls(props({ view: 'descendants' }));
        expect(screen.queryByRole('switch', { name: en.treeView.show_empty_slots })).toBeNull();
        cleanup();
        renderControls(props({ view: 'focus' }));
        expect(screen.queryByRole('switch', { name: en.treeView.show_empty_slots })).toBeNull();
        // A viewer can't add a parent, so the page passes no handler and the switch hides.
        cleanup();
        renderControls(props({ view: 'ancestors', onShowGapsChange: undefined }));
        expect(screen.queryByRole('switch', { name: en.treeView.show_empty_slots })).toBeNull();
    });

    it('fades partners, in descendants only', () => {
        const p = props();
        renderControls(p);
        const sw = screen.getByRole('switch', { name: en.treeView.fade_partners });
        expect(sw.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(sw);
        expect(p.onMutePartnersChange).toHaveBeenCalledWith(true);
        cleanup();
        renderControls(props({ view: 'ancestors' }));
        expect(screen.queryByRole('switch', { name: en.treeView.fade_partners })).toBeNull();
    });

    // #350: off by default, descendants only.
    it("turns partners' other marriages on, in descendants only", () => {
        const p = props();
        renderControls(p);
        const sw = screen.getByRole('switch', { name: en.treeView.show_step_families });
        expect(sw.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(sw);
        expect(p.onStepFamiliesChange).toHaveBeenCalledWith(true);
    });

    it("has no other-marriages switch in ancestors", () => {
        renderControls(props({ view: 'ancestors' }));
        expect(screen.queryByRole('switch', { name: en.treeView.show_step_families })).toBeNull();
    });

    // A person's own stepchildren: off by default, in descendants and focus.
    it('turns step-children on, in descendants and focus but not ancestors', () => {
        const p = props();
        renderControls(p);
        const sw = screen.getByRole('switch', { name: en.treeView.show_step_children });
        expect(sw.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(sw);
        expect(p.onStepChildrenChange).toHaveBeenCalledWith(true);
    });

    it('offers the step-children switch in focus and not in ancestors', () => {
        const focus = renderControls(props({ view: 'focus' }));
        expect(screen.getByRole('switch', { name: en.treeView.show_step_children })).toBeTruthy();
        focus.unmount();
        renderControls(props({ view: 'ancestors' }));
        expect(screen.queryByRole('switch', { name: en.treeView.show_step_children })).toBeNull();
    });

    // #12: the line under the name, Dates by default, for both orientations.
    it('picks what goes under the name', () => {
        const p = props();
        renderControls(p);
        const field = screen.getByRole('combobox', { name: en.treeView.under_name });
        expect(field.textContent).toContain(en.treeView.under_name_dates);
        fireEvent.click(field);
        expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
            en.treeView.under_name_dates, en.treeView.under_name_occupation, en.treeView.under_name_residence, en.treeView.under_name_birthplace,
        ]);
        fireEvent.click(screen.getByRole('option', { name: en.treeView.under_name_residence }));
        expect(p.onUnderNameChange).toHaveBeenCalledWith('residence');
    });

    it('disables Second name in the horizontal layout and says why', () => {
        renderControls(props({ orientation: 'horizontal', secondNameType: 'Nickname' }));
        const field = screen.getByRole('combobox', { name: en.treeView.second_name }) as HTMLButtonElement;
        expect(field.disabled).toBe(true);
        expect(field.textContent).toContain(en.personDetail.vtype_nickname);
        expect(screen.getByText(en.treeView.second_name_vertical_only)).toBeTruthy();
    });

    // #376: the Display sheet below lg holds the chart switch; with the fan on,
    // only the fan's own settings show.
    it('shows the Chart switch only when it has a handler', () => {
        renderControls(props());
        expect(screen.queryByRole('radiogroup', { name: en.treeView.chart })).toBeNull();
        cleanup();
        const onChartChange = vi.fn();
        renderControls(props({ onChartChange }));
        fireEvent.click(screen.getByRole('radio', { name: en.treeView.chart_fan }));
        expect(onChartChange).toHaveBeenCalledWith('fan');
    });

    it('shows the fan settings instead of the tree ones', () => {
        const p = props({ chart: 'fan', view: 'ancestors' });
        renderControls(p);
        expect(screen.queryByRole('radiogroup', { name: en.treeView.orientation })).toBeNull();
        expect(screen.queryByRole('slider', { name: en.treeView.depth })).toBeNull();
        fireEvent.click(screen.getByRole('radio', { name: en.treeView.fan_shape_full }));
        expect(p.onFanShapeChange).toHaveBeenCalledWith('full');
        fireEvent.change(screen.getByRole('slider', { name: en.treeView.fan_generations }), { target: { value: '7' } });
        expect(p.onFanGenerationsChange).toHaveBeenCalledWith(7);
        fireEvent.click(screen.getByRole('radio', { name: en.treeView.fan_colour_plain }));
        expect(p.onFanColourChange).toHaveBeenCalledWith('plain');
        fireEvent.click(screen.getByRole('switch', { name: en.treeView.fan_show_years }));
        expect(p.onFanYearsChange).toHaveBeenCalledWith(false);
        expect(screen.getByRole('switch', { name: en.treeView.show_empty_slots })).toBeTruthy();
    });

    it('offers the fan angle for the half circle only', () => {
        const p = props({ chart: 'fan', view: 'ancestors' });
        renderControls(p);
        fireEvent.change(screen.getByRole('slider', { name: en.treeView.fan_angle }), { target: { value: '210' } });
        expect(p.onFanSweepChange).toHaveBeenCalledWith(210);
        cleanup();
        renderControls(props({ chart: 'fan', view: 'ancestors', fanShape: 'full' }));
        expect(screen.queryByRole('slider', { name: en.treeView.fan_angle })).toBeNull();
    });
});

