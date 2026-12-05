/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import { TreeControlBar } from '@/app/tree/TreeControlBar';
import type { TreeDisplayProps } from '@/app/tree/TreeDisplayControls';
import type { useTreeSearch } from '@/app/tree/useTreeSearch';

vi.mock('@/app/contexts/TreeContext', () => ({ useTree: () => ({ activeTreeId: 1 }) }));
vi.mock('@/app/components/PersonAvatar', () => ({ default: () => <span data-testid="avatar" /> }));

const display: TreeDisplayProps = {
    orientation: 'vertical', onOrientationChange: vi.fn(),
    barZoomThreshold: 0.5, onBarZoomThresholdChange: vi.fn(),
    depth: 3, maxDepth: 3, onDepthCommit: vi.fn(), showAges: false, onShowAgesChange: vi.fn(), showStatus: true, onShowStatusChange: vi.fn(), colorblind: false, onColorblindChange: vi.fn(),
    secondNameType: null, onSecondNameTypeChange: vi.fn(), underName: 'dates', onUnderNameChange: vi.fn(), spacing: 'normal', onSpacingChange: vi.fn(), arrangement: 'compact', onArrangementChange: vi.fn(), showGaps: true, onShowGapsChange: vi.fn(), stepFamilies: false, onStepFamiliesChange: vi.fn(), stepChildren: false, onStepChildrenChange: vi.fn(), mutePartners: false, onMutePartnersChange: vi.fn(), view: 'descendants', chart: 'tree', fanShape: 'half', onFanShapeChange: vi.fn(), fanGenerations: 5, onFanGenerationsChange: vi.fn(), fanColour: 'lines', onFanColourChange: vi.fn(), fanYears: true, onFanYearsChange: vi.fn(), fanSweep: 180, onFanSweepChange: vi.fn(), hourglassUp: 4, onHourglassUpChange: vi.fn(), hourglassDown: 2, onHourglassDownChange: vi.fn(), pedigreeGenerations: 4, onPedigreeGenerationsChange: vi.fn(), pedigreeBoxes: 'full', onPedigreeBoxesChange: vi.fn(), pedigreeNumbers: true, onPedigreeNumbersChange: vi.fn(),
};

function search(): ReturnType<typeof useTreeSearch> {
    return {
        searchQuery: '', setSearchQuery: vi.fn(), showDropdown: false, setShowDropdown: vi.fn(),
        searchRef: { current: null }, dropdownRef: { current: null },
        filteredPeople: [], allFilteredPeople: [], visibleCount: 20, hasMore: false,
        handleDropdownScroll: vi.fn(), handlePersonSelect: vi.fn(),
    };
}

function renderBar(over: Partial<React.ComponentProps<typeof TreeControlBar>> = {}) {
    const props: React.ComponentProps<typeof TreeControlBar> = {
        mode: 'descendants', ready: true, canViewDescendants: true, canViewAncestors: false, canFocus: true,
        onModeChange: vi.fn(),
        currentPersonInfo: { id: 7, name: 'Agnes Whitfield', isRoot: true, isLeaf: false, hasAncestors: false, hasDescendants: true, isIsolated: false },
        rootFace: null, onBringIntoView: vi.fn(), canExport: true, onExport: vi.fn(), onPrint: vi.fn(), isExporting: false,
        selectedRootId: 7, search: search(), display, ...over,
    };
    render(<NextIntlClientProvider locale="en" messages={en}><TreeControlBar {...props} /></NextIntlClientProvider>);
    return props;
}

// The desktop tree's one control bar (#71).
describe('TreeControlBar', () => {
    it('names the root person and brings them into view without a label change', () => {
        const p = renderBar();
        expect(screen.getByText('Agnes Whitfield')).toBeTruthy();
        const bring = screen.getByRole('button', { name: en.treeView.bring_into_view });
        expect(bring.getAttribute('title')).toBe('Scroll the tree back to Agnes Whitfield');
        fireEvent.click(bring);
        expect(p.onBringIntoView).toHaveBeenCalledOnce();
    });

    it('keeps an impossible direction visible but disabled, with the reason', () => {
        renderBar();
        const ancestors = screen.getByRole('radio', { name: new RegExp(en.treeView.leaf_view) }) as HTMLButtonElement;
        expect(ancestors.disabled).toBe(true);
        expect(ancestors.getAttribute('title')).toBe(en.treeView.no_ancestors_tooltip);
    });

    it('hides Export for view-only members', () => {
        renderBar({ canExport: false });
        expect(screen.queryByRole('button', { name: en.treeView.export_jpeg })).toBeNull();
    });

    it('opens Display with Layout, Depth and Show ages, and closes on Escape', () => {
        renderBar();
        const trigger = screen.getByRole('button', { name: en.treeView.display });
        fireEvent.click(trigger);
        expect(screen.getByRole('dialog', { name: en.treeView.display_title })).toBeTruthy();
        expect(screen.getByRole('switch', { name: en.treeView.show_ages })).toBeTruthy();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    // Second name's list portals to <body>; picking from it must not close the menu
    // before the pick lands.
    it('keeps Display open while a Second name is picked', () => {
        const onSecondNameTypeChange = vi.fn();
        renderBar({ display: { ...display, onSecondNameTypeChange } });
        fireEvent.click(screen.getByRole('button', { name: en.treeView.display }));
        fireEvent.click(screen.getByRole('combobox', { name: en.treeView.second_name }));
        const option = screen.getByRole('option', { name: en.personDetail.vtype_given });
        fireEvent.pointerDown(option);
        fireEvent.click(option);
        expect(onSecondNameTypeChange).toHaveBeenCalledWith('Given');
        expect(screen.getByRole('dialog', { name: en.treeView.display_title })).toBeTruthy();
    });

    it('focuses Find on / before the global search sees it', () => {
        renderBar();
        const ev = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
        document.body.dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(screen.getByRole('textbox', { name: en.treeView.find_in_tree }));
    });

    // #376 P1: Chart sits before the direction switch; the fan draws ancestors only.
    it('switches to the fan chart from the Chart menu', () => {
        const onChartChange = vi.fn();
        renderBar({ display: { ...display, onChartChange } });
        fireEvent.click(screen.getByRole('button', { name: `${en.treeView.chart}: ${en.treeView.chart_tree}` }));
        const menu = screen.getByRole('menu', { name: en.treeView.chart });
        expect(within(menu).getByRole('menuitemradio', { name: new RegExp(en.treeView.chart_tree) }).getAttribute('aria-checked')).toBe('true');
        fireEvent.click(within(menu).getByRole('menuitemradio', { name: new RegExp(en.treeView.chart_fan) }));
        expect(onChartChange).toHaveBeenCalledWith('fan');
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('disables every direction with a reason while the fan is on', () => {
        renderBar({ mode: 'ancestors', display: { ...display, chart: 'fan', onChartChange: vi.fn() } });
        const descendants = screen.getByRole('radio', { name: new RegExp(en.treeView.root_view) }) as HTMLButtonElement;
        const focus = screen.getByRole('radio', { name: new RegExp(en.treeView.focus_view) }) as HTMLButtonElement;
        expect(descendants.disabled).toBe(true);
        expect(focus.disabled).toBe(true);
        expect(descendants.getAttribute('title')).toBe(en.treeView.fan_ancestors_only);
        // Ancestors is off and unselected too: the fan follows no direction choice.
        const ancestors = screen.getByRole('radio', { name: new RegExp(en.treeView.leaf_view) }) as HTMLButtonElement;
        expect(ancestors.disabled).toBe(true);
        expect(ancestors.getAttribute('aria-checked')).toBe('false');
    });
});
