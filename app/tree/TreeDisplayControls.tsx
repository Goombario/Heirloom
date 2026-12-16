'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SegmentedControl } from '@/app/components/ui/SegmentedControl';
import { SelectField } from '@/app/components/ui/Select';
import { TREE_SECOND_NAME_TYPES, TREE_UNDER_NAME, type TreeSecondNameType, type TreeUnderName } from '@/app/components/tree/types';
import { cx } from '@/app/components/ui/cx';
import { TREE_SPACINGS, TREE_ARRANGEMENTS, type TreeSpacing, type TreeArrangement, type TreeOrientation } from '@/lib/tree/geometry';
import { FAN_LOOK_COLOURS, FAN_RESEARCH_COLOURS, FAN_HALF_SWEEP, FAN_HALF_SWEEP_MAX, FAN_HALF_SWEEP_STEP, FAN_MAX_GENERATIONS, FAN_MIN_GENERATIONS, FAN_SHAPES, type FanColour, type FanShape } from '@/lib/tree/fan';
import { PEDIGREE_BOXES, PEDIGREE_MAX_GENERATIONS, PEDIGREE_MIN_GENERATIONS, type PedigreeBoxes } from '@/lib/tree/pedigree';
import { HOURGLASS_DOWN_MAX, HOURGLASS_DOWN_MIN, HOURGLASS_UP_MAX, HOURGLASS_UP_MIN } from '@/lib/tree/hourglass';
import { TREE_CHARTS, type TreeChart } from './useTreeDisplayPrefs';

/** Mini pedigree glyph flowing downward — the vertical (portrait-card) layout. */
function TreeIconVertical() {
    return (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="5.5" y="1.5" width="5" height="3.5" rx="1" />
            <rect x="1.5" y="11" width="5" height="3.5" rx="1" />
            <rect x="9.5" y="11" width="5" height="3.5" rx="1" />
            <path d="M8 5 V8 M4 11 V8 H12 V11" />
        </svg>
    );
}

/** Mini pedigree glyph of small round portraits flowing downward — Vertical compact (#379). */
function TreeIconCompact() {
    return (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="8" cy="3" r="2" />
            <circle cx="3.5" cy="13" r="2" />
            <circle cx="12.5" cy="13" r="2" />
            <path d="M8 5 V8 M3.5 11 V8 H12.5 V11" />
        </svg>
    );
}

/** Mini pedigree glyph flowing rightward — the horizontal (bar-card) layout. */
function TreeIconHorizontal() {
    return (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="1.5" y="5.5" width="3.5" height="5" rx="1" />
            <rect x="11" y="1.5" width="3.5" height="5" rx="1" />
            <rect x="11" y="9.5" width="3.5" height="5" rx="1" />
            <path d="M5 8 H8 M8 4 V12 M8 4 H11 M8 12 H11" />
        </svg>
    );
}

export interface TreeDisplayProps {
    /** The Layout: Vertical picture, Vertical compact (#379) or Horizontal bars. */
    orientation: TreeOrientation;
    onOrientationChange: (o: TreeOrientation) => void;
    /** True in focus view — horizontal isn't available there (Phase 1). */
    /** DEBUG (bar review): zoom threshold for the bar's name-only mode. */
    barZoomThreshold: number;
    onBarZoomThresholdChange: (v: number) => void;
    /** Currently-applied generation limit (equals maxDepth when showing all). */
    depth: number;
    /** The tree's natural depth — the slider maximum ("all gens"). */
    maxDepth: number;
    /** Called on slider release with the chosen depth (re-lays out once, not per tick). */
    onDepthCommit: (value: number) => void;
    /** Ages on the cards, beside the status mark (#271, #736). */
    showAges: boolean;
    onShowAgesChange: (v: boolean) => void;
    /** The living-status mark on the cards (#68). Off hides only the mark. */
    showStatus: boolean;
    onShowStatusChange: (v: boolean) => void;
    /** Shape markers on branch edges, so multi-spouse families don't rely on colour alone. */
    colorblind: boolean;
    onColorblindChange: (v: boolean) => void;
    /** The name type shown as a second line on vertical cards, or null for none. */
    secondNameType: TreeSecondNameType | null;
    onSecondNameTypeChange: (v: TreeSecondNameType | null) => void;
    /** The card's line under the name (#12): dates or one fact. */
    underName: TreeUnderName;
    onUnderNameChange: (v: TreeUnderName) => void;
    /** Gaps between cards and generations (#249); Normal is today's. */
    spacing: TreeSpacing;
    onSpacingChange: (v: TreeSpacing) => void;
    /** Compact (today) or Even (#250). */
    arrangement: TreeArrangement;
    onArrangementChange: (v: TreeArrangement) => void;
    /** Ancestors only: the Even chart's dashed slots and the Compact chart's
     *  stubs for unknown parents (no other view draws them). Only for people who
     *  can add a parent (contribute and up); without the handler the switch is hidden. */
    showGaps: boolean;
    onShowGapsChange?: (v: boolean) => void;
    /** A partner's other marriages, drawn faded (#350); descendants only. */
    stepFamilies: boolean;
    onStepFamiliesChange: (v: boolean) => void;
    stepChildren: boolean;
    onStepChildrenChange: (v: boolean) => void;
    /** Partner cards faded so the bloodline reads alone; descendants only. */
    mutePartners: boolean;
    onMutePartnersChange: (v: boolean) => void;
    /** The tree's view; focus has no arrangement. */
    view: 'descendants' | 'ancestors' | 'focus';
    /** Tree or Fan chart (#376). The switch shows here only with a handler: the
     *  Display sheet holds it below lg; the lg bar has its own Chart menu. */
    chart: TreeChart;
    onChartChange?: (c: TreeChart) => void;
    /** The fan chart's own settings (#376); with the fan on, only these show. */
    fanShape: FanShape;
    onFanShapeChange: (v: FanShape) => void;
    fanGenerations: number;
    onFanGenerationsChange: (v: number) => void;
    fanColour: FanColour;
    onFanColourChange: (v: FanColour) => void;
    fanYears: boolean;
    onFanYearsChange: (v: boolean) => void;
    /** The half fan's angle in degrees, 180 to 270 (Half circle only). */
    fanSweep: number;
    onFanSweepChange: (v: number) => void;
    /** The hourglass's generations up (counting the centre person) and down (#409). */
    hourglassUp: number;
    onHourglassUpChange: (v: number) => void;
    hourglassDown: number;
    onHourglassDownChange: (v: number) => void;
    /** The pedigree's generations (counting the start person), box words and numbers (#410). */
    pedigreeGenerations: number;
    /** The Generations slider's top for this start person: as far back as their line is known (at most 7). */
    pedigreeMaxGenerations?: number;
    onPedigreeGenerationsChange: (v: number) => void;
    pedigreeBoxes: PedigreeBoxes;
    /** Absent on a phone, where the boxes always show names and years. */
    onPedigreeBoxesChange?: (v: PedigreeBoxes) => void;
    pedigreeNumbers: boolean;
    onPedigreeNumbersChange: (v: boolean) => void;
}

/** Each "Second name" choice's label: the person page's own name-type words. */
const SECOND_NAME_LABEL = {
    Nickname: 'vtype_nickname',
    Maiden: 'vtype_maiden',
    Married: 'vtype_married',
    Anglicized: 'vtype_anglicized',
    Alias: 'vtype_alias',
    Given: 'vtype_given',
} as const satisfies Record<TreeSecondNameType, string>;

/**
 * The tree's display settings: orientation, depth, ages and the dev-only bar aids.
 * One component for the desktop Display menu (#71) and the Display sheet below lg, so a
 * setting added later can't go missing at small widths again (#936).
 */
export function TreeDisplayControls({
    orientation, onOrientationChange,
    barZoomThreshold, onBarZoomThresholdChange,
    depth, maxDepth, onDepthCommit, showAges, onShowAgesChange, showStatus, onShowStatusChange,
    colorblind, onColorblindChange, secondNameType, onSecondNameTypeChange,
    underName, onUnderNameChange, spacing, onSpacingChange, arrangement, onArrangementChange, showGaps, onShowGapsChange, stepFamilies, onStepFamiliesChange, stepChildren, onStepChildrenChange, mutePartners, onMutePartnersChange, view,
    chart, onChartChange, fanShape, onFanShapeChange, fanGenerations, onFanGenerationsChange, fanColour, onFanColourChange, fanYears, onFanYearsChange,
    fanSweep, onFanSweepChange, hourglassUp, onHourglassUpChange, hourglassDown, onHourglassDownChange,
    pedigreeGenerations, pedigreeMaxGenerations = PEDIGREE_MAX_GENERATIONS, onPedigreeGenerationsChange, pedigreeBoxes, onPedigreeBoxesChange, pedigreeNumbers, onPedigreeNumbersChange,
}: TreeDisplayProps) {
    const t = useTranslations('treeView');
    const tNames = useTranslations('personDetail');

    // Live slider position while dragging. The applied depth only changes on
    // release (commit) so a large tree isn't re-laid-out on every tick.
    const [live, setLive] = useState(depth);
    useEffect(() => { setLive(depth); }, [depth]);

    // Only worth showing when there are at least two positions to choose between.
    const showDepth = maxDepth >= 2;
    const atMax = live >= maxDepth;
    const commit = () => { if (live !== depth) onDepthCommit(live); };

    // Bars (horizontal) don't draw the second line yet; the choice is kept for both vertical cards.
    const underNameId = useId();
    const underNameOptions = TREE_UNDER_NAME.map((v) => ({ value: v, label: t(`under_name_${v}`) }));
    const secondNameId = useId();
    const secondNameDisabled = orientation === 'horizontal';
    const secondNameOptions = [
        { value: 'none', label: t('second_name_none') },
        ...TREE_SECOND_NAME_TYPES.map((type) => ({ value: type, label: tNames(SECOND_NAME_LABEL[type]) })),
    ];

    const chartSwitch = onChartChange && (
        <div>
            <div className="eyebrow mb-2">{t('chart')}</div>
            <SegmentedControl
                fullWidth
                aria-label={t('chart')}
                value={chart}
                onChange={(v) => onChartChange(v as TreeChart)}
                orientation="vertical"
                options={TREE_CHARTS.map((v) => ({ v, l: t(`chart_${v}`) }))}
            />
        </div>
    );

    // The pedigree (#410): Generations as a slider, like the fan's, then what the boxes show.
    if (chart === 'pedigree') {
        return (
            <>
                {chartSwitch}
                <RangeRow label={t('fan_generations')} value={Math.min(pedigreeGenerations, pedigreeMaxGenerations)} min={PEDIGREE_MIN_GENERATIONS} max={pedigreeMaxGenerations} onChange={onPedigreeGenerationsChange} />
                {onPedigreeBoxesChange && (
                    <div>
                        <div className="eyebrow mb-2">{t('pedigree_boxes')}</div>
                        <SegmentedControl
                            fullWidth
                            aria-label={t('pedigree_boxes')}
                            value={pedigreeBoxes}
                            onChange={(v) => onPedigreeBoxesChange(v as PedigreeBoxes)}
                            options={PEDIGREE_BOXES.map((v) => ({ v, l: t(`pedigree_boxes_${v}`) }))}
                        />
                    </div>
                )}
                <DisplaySwitch label={t('pedigree_numbers')} checked={pedigreeNumbers} onChange={onPedigreeNumbersChange} />
                {onShowGapsChange && <DisplaySwitch label={t('show_empty_slots')} checked={showGaps} onChange={onShowGapsChange} />}
            </>
        );
    }

    // The hourglass (#409): the fan's colour and years above, two Generations below.
    if (chart === 'hourglass') {
        return (
            <>
                {chartSwitch}
                <RangeRow label={t('hourglass_up')} value={hourglassUp} min={HOURGLASS_UP_MIN} max={HOURGLASS_UP_MAX} onChange={onHourglassUpChange} />
                <RangeRow label={t('hourglass_down')} value={hourglassDown} min={HOURGLASS_DOWN_MIN} max={HOURGLASS_DOWN_MAX} onChange={onHourglassDownChange} />
                <FanColourList value={fanColour} onChange={onFanColourChange} />
                <p className="m-0 -mt-2 text-xs text-text-muted">{t('hourglass_colour_note')}</p>
                <DisplaySwitch label={t('fan_show_years')} checked={fanYears} onChange={onFanYearsChange} />
                {onShowGapsChange && <DisplaySwitch label={t('show_empty_slots')} checked={showGaps} onChange={onShowGapsChange} />}
                <DisplaySwitch label={t('colorblind_mode')} checked={colorblind} onChange={onColorblindChange} />
            </>
        );
    }

    // The fan chart's settings (#376): the tree's layout settings don't apply to it.
    if (chart === 'fan') {
        return (
            <>
                {chartSwitch}
                <div>
                    <div className="eyebrow mb-2">{t('fan_shape')}</div>
                    <SegmentedControl
                        fullWidth
                        aria-label={t('fan_shape')}
                        value={fanShape}
                        onChange={(v) => onFanShapeChange(v as FanShape)}
                        options={FAN_SHAPES.map((v) => ({ v, l: t(`fan_shape_${v}`) }))}
                    />
                </div>
                {fanShape === 'half' && (
                    <div>
                        <div className="row mb-1.5" style={{ justifyContent: 'space-between' }}>
                            <span className="eyebrow">{t('fan_angle')}</span>
                            <span className="tabular-nums text-xs muted">{t('fan_angle_value', { degrees: fanSweep })}</span>
                        </div>
                        <input
                            type="range"
                            min={FAN_HALF_SWEEP}
                            max={FAN_HALF_SWEEP_MAX}
                            step={FAN_HALF_SWEEP_STEP}
                            value={fanSweep}
                            aria-label={t('fan_angle')}
                            aria-valuetext={t('fan_angle_value', { degrees: fanSweep })}
                            onChange={(e) => onFanSweepChange(Number(e.target.value))}
                            style={{ width: '100%', accentColor: 'var(--primary)', cursor: 'pointer' }}
                        />
                        <div className="row text-xs" style={{ justifyContent: 'space-between' }}>
                            <span className="muted">{t('fan_angle_value', { degrees: FAN_HALF_SWEEP })}</span>
                            <span className="muted">{t('fan_angle_value', { degrees: FAN_HALF_SWEEP_MAX })}</span>
                        </div>
                    </div>
                )}
                <div>
                    <div className="row mb-1.5" style={{ justifyContent: 'space-between' }}>
                        <span className="eyebrow">{t('fan_generations')}</span>
                        <span className="tabular-nums text-xs muted">{fanGenerations}</span>
                    </div>
                    <input
                        type="range"
                        min={FAN_MIN_GENERATIONS}
                        max={FAN_MAX_GENERATIONS}
                        value={fanGenerations}
                        aria-label={t('fan_generations')}
                        onChange={(e) => onFanGenerationsChange(Number(e.target.value))}
                        style={{ width: '100%', accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                    <div className="row text-xs" style={{ justifyContent: 'space-between' }}>
                        <span className="muted">{FAN_MIN_GENERATIONS}</span>
                        <span className="muted">{FAN_MAX_GENERATIONS}</span>
                    </div>
                </div>
                <FanColourList value={fanColour} onChange={onFanColourChange} />
                <DisplaySwitch label={t('fan_show_years')} checked={fanYears} onChange={onFanYearsChange} />
                {onShowGapsChange && <DisplaySwitch label={t('show_empty_slots')} checked={showGaps} onChange={onShowGapsChange} />}
                {/* Symbols and counts on the research views' segments (#394). */}
                <DisplaySwitch label={t('colorblind_mode')} checked={colorblind} onChange={onColorblindChange} />
            </>
        );
    }

    return (
        <>
            {chartSwitch}
            <div>
                <div className="eyebrow mb-2">{t('orientation')}</div>
                {/* Stays truthful in focus view: the control is disabled there, but the
                    canvas is still laid out vertically, so the current layout stays marked. */}
                {/* Three choices with two-word labels don't fit across the menu, so
                    they stack (#379). */}
                <SegmentedControl
                    fullWidth
                    orientation="vertical"
                    aria-label={t('orientation')}
                    value={orientation}
                    onChange={(v) => onOrientationChange(v as typeof orientation)}
                    options={[
                        { v: 'vertical', l: t('layout_vertical_picture'), icon: <TreeIconVertical /> },
                        { v: 'compact', l: t('layout_vertical_compact'), icon: <TreeIconCompact /> },
                        { v: 'horizontal', l: t('layout_horizontal'), icon: <TreeIconHorizontal /> },
                    ]}
                />
            </div>

            <div>
                <div className="eyebrow mb-2">{t('arrangement')}</div>
                <SegmentedControl
                    fullWidth
                    aria-label={t('arrangement')}
                    disabled={view === 'focus'}
                    value={arrangement}
                    onChange={(v) => onArrangementChange(v as TreeArrangement)}
                    options={TREE_ARRANGEMENTS.map((v) => ({ v, l: t(`arrangement_${v}`) }))}
                />
                {view === 'focus' && <div className="muted text-xs mt-1">{t('arrangement_focus_na')}</div>}
            </div>

            <div>
                <div className="eyebrow mb-2">{t('spacing')}</div>
                <SegmentedControl
                    fullWidth
                    aria-label={t('spacing')}
                    value={spacing}
                    onChange={(v) => onSpacingChange(v as TreeSpacing)}
                    options={TREE_SPACINGS.map((v) => ({ v, l: t(`spacing_${v}`) }))}
                />
            </div>

            {showDepth && (
                <div>
                    <div className="row mb-1.5" style={{ justifyContent: 'space-between' }}>
                        <span className="eyebrow">{t('depth')}</span>
                        <span className="tabular-nums text-xs muted">
                            {atMax ? t('all_gens') : t('depth_gens', { count: live })}
                        </span>
                    </div>
                    <input
                        type="range"
                        min={1}
                        max={maxDepth}
                        value={live}
                        aria-label={t('depth')}
                        onChange={(e) => setLive(Number(e.target.value))}
                        onPointerUp={commit}
                        onKeyUp={commit}
                        onBlur={commit}
                        style={{ width: '100%', accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                    <div className="row text-xs" style={{ justifyContent: 'space-between' }}>
                        <span className="muted">1</span>
                        <span className="muted">{maxDepth}</span>
                    </div>
                </div>
            )}

            <div>
                <label htmlFor={underNameId} className="eyebrow mb-2 block">{t('under_name')}</label>
                <SelectField
                    id={underNameId}
                    value={underName}
                    onChange={(v) => onUnderNameChange(v as TreeUnderName)}
                    options={underNameOptions}
                />
            </div>

            <div>
                <label htmlFor={secondNameId} className="eyebrow mb-2 block">{t('second_name')}</label>
                <SelectField
                    id={secondNameId}
                    value={secondNameType ?? 'none'}
                    onChange={(v) => onSecondNameTypeChange(v === 'none' ? null : v as TreeSecondNameType)}
                    options={secondNameOptions}
                    disabled={secondNameDisabled}
                />
                {secondNameDisabled && <div className="muted text-xs mt-1">{t('second_name_vertical_only')}</div>}
            </div>

            <DisplaySwitch label={t('show_ages')} checked={showAges} onChange={onShowAgesChange} />
            <DisplaySwitch label={t('show_living_status')} checked={showStatus} onChange={onShowStatusChange} />
            {view === 'ancestors' && onShowGapsChange && <DisplaySwitch label={t('show_empty_slots')} checked={showGaps} onChange={onShowGapsChange} />}
            {view === 'descendants' && <DisplaySwitch label={t('fade_partners')} checked={mutePartners} onChange={onMutePartnersChange} />}
            {view !== 'ancestors' && <DisplaySwitch label={t('show_step_children')} checked={stepChildren} onChange={onStepChildrenChange} />}
            {view === 'descendants' && <DisplaySwitch label={t('show_step_families')} checked={stepFamilies} onChange={onStepFamiliesChange} />}
            <DisplaySwitch label={t('colorblind_mode')} checked={colorblind} onChange={onColorblindChange} />

            {/* DEBUG — horizontal-bar review aid. Dev-only; not shipped. Tunes the
                zoom-out threshold live. */}
            {process.env.NODE_ENV === 'development' && orientation === 'horizontal' && (
                <div className="border-t border-t-[color:var(--border)] border-dashed pt-2.5">
                    <div className="eyebrow mb-2" style={{ color: 'var(--text-muted)' }}>Debug · bar</div>

                    <div className="row mb-1.5" style={{ justifyContent: 'space-between' }}>
                        <span className="eyebrow" style={{ color: 'var(--text-muted)' }}>Zoom cutoff</span>
                        <span className="tabular-nums text-xs muted">{barZoomThreshold.toFixed(2)}</span>
                    </div>
                    <input
                        type="range"
                        min={0.3}
                        max={0.9}
                        step={0.05}
                        value={barZoomThreshold}
                        aria-label="Bar zoom cutoff"
                        onChange={(e) => onBarZoomThresholdChange(Number(e.target.value))}
                        style={{ width: '100%', accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                </div>
            )}
        </>
    );
}

/** Each colour choice's tiny swatch strip, so the views can be told apart before picking (#394). */
const FAN_MINI: Record<FanColour, string[]> = {
    lines: ['#34d399', '#a78bfa', '#fb923c', '#38bdf8'].map((c) => `color-mix(in srgb, ${c} 42%, var(--card))`),
    plain: ['var(--card)', 'color-mix(in srgb, var(--text) 6%, var(--card))', 'var(--card)', 'color-mix(in srgb, var(--text) 6%, var(--card))'],
    country: ['var(--fan-country-0)', 'var(--fan-country-1)', 'var(--fan-country-2)', 'var(--fan-country-3)'],
    sourcing: ['var(--card)', 'var(--fan-sourcing-1)', 'var(--fan-sourcing-2)', 'var(--fan-sourcing-3)'],
    photos: ['var(--card)', 'var(--fan-count-1)', 'var(--fan-count-2)', 'var(--fan-count-3)'],
    notes: ['var(--card)', 'var(--fan-count-1)', 'var(--fan-count-2)', 'var(--fan-count-3)'],
    research: ['var(--fan-research-problem)', 'var(--fan-research-look)', 'var(--fan-research-case)'],
};

/**
 * The fan's Colour choice (#394 V1): a list in two groups, the looks (Family lines,
 * Plain) and the research views, each with a swatch strip. Arrow keys move the
 * choice, as in any radio group.
 */
function FanColourList({ value, onChange }: { value: FanColour; onChange: (v: FanColour) => void }) {
    const t = useTranslations('treeView');
    const all: FanColour[] = [...FAN_LOOK_COLOURS, ...FAN_RESEARCH_COLOURS];
    const groupId = useId();
    const move = (e: React.KeyboardEvent, v: FanColour) => {
        const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = all[(all.indexOf(v) + step + all.length) % all.length];
        onChange(next);
        (e.currentTarget.parentElement?.parentElement?.querySelector(`[data-fan-colour="${next}"]`) as HTMLElement | null)?.focus();
    };
    const option = (v: FanColour) => (
        <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            tabIndex={value === v ? 0 : -1}
            data-fan-colour={v}
            onClick={() => onChange(v)}
            onKeyDown={(e) => move(e, v)}
            className={cx('flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left text-sm text-text cursor-pointer focus-ring-inset hover:bg-hover-surface', value === v && 'bg-surface-2 font-semibold')}
        >
            <span aria-hidden="true" className={cx('shrink-0 w-3.5 h-3.5 rounded-full border-[1.5px]', value === v ? 'border-[4.5px] border-[color:var(--primary)]' : 'border-text-muted')} />
            <span aria-hidden="true" className="inline-flex shrink-0 overflow-hidden rounded-[4px] border border-border">
                {FAN_MINI[v].map((c, i) => <i key={i} className="block w-[7px] h-3.5" style={{ background: c }} />)}
            </span>
            <span className="flex-1 min-w-0">{t(`fan_colour_${v}`)}</span>
        </button>
    );
    return (
        <div>
            <div id={groupId} className="eyebrow mb-1.5">{t('fan_colour')}</div>
            <div role="radiogroup" aria-labelledby={groupId} className="grid gap-px">
                <div className="text-xs text-text-muted mt-0.5 mb-0.5 ml-1.5">{t('fan_colour_group_looks')}</div>
                <div className="grid gap-px">{FAN_LOOK_COLOURS.map(option)}</div>
                <div className="text-xs text-text-muted mt-1.5 mb-0.5 ml-1.5">{t('fan_colour_group_research')}</div>
                <div className="grid gap-px">{FAN_RESEARCH_COLOURS.map(option)}</div>
            </div>
        </div>
    );
}

/** A labelled whole-number slider with its value and both ends (the fan's Generations pattern). */
export function RangeRow({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
    return (
        <div>
            <div className="row mb-1.5" style={{ justifyContent: 'space-between' }}>
                <span className="eyebrow">{label}</span>
                <span className="tabular-nums text-xs muted">{value}</span>
            </div>
            <input
                type="range"
                min={min}
                max={max}
                value={value}
                aria-label={label}
                onChange={(e) => onChange(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--primary)', cursor: 'pointer' }}
            />
            <div className="row text-xs" style={{ justifyContent: 'space-between' }}>
                <span className="muted">{min}</span>
                <span className="muted">{max}</span>
            </div>
        </div>
    );
}

/** One on/off row in the Display controls. */
export function DisplaySwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
    const labelId = useId();
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-labelledby={labelId}
            onClick={() => onChange(!checked)}
            className="flex w-full items-center gap-3 text-left cursor-pointer rounded-[6px] focus-ring"
        >
            <span className="flex-1 min-w-0">
                <span id={labelId} className="block text-sm font-medium text-text">{label}</span>
            </span>
            <span
                aria-hidden="true"
                className={cx(
                    'relative shrink-0 w-9 h-[22px] rounded-full transition-colors motion-reduce:transition-none',
                    checked ? 'bg-text' : 'bg-border',
                )}
            >
                <span className={cx(
                    'absolute left-[3px] top-[3px] w-4 h-4 rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform motion-reduce:transition-none',
                    checked ? 'translate-x-[14px] bg-card' : 'bg-white',
                )} />
            </span>
        </button>
    );
}
