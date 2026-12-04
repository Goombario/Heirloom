'use client';

import { useState, useEffect, useCallback } from 'react';
import { TREE_SPACINGS, TREE_ARRANGEMENTS, type TreeSpacing, type TreeArrangement } from '@/lib/tree/geometry';
import { TREE_SECOND_NAME_TYPES, TREE_UNDER_NAME, type TreeSecondNameType, type TreeUnderName } from '@/app/components/tree/types';
import { FAN_COLOURS, FAN_HALF_SWEEP, FAN_HALF_SWEEP_MAX, FAN_MAX_GENERATIONS, FAN_MIN_GENERATIONS, FAN_SHAPES, type FanColour, type FanShape } from '@/lib/tree/fan';
import { HOURGLASS_DOWN_MAX, HOURGLASS_DOWN_MIN, HOURGLASS_UP_MAX, HOURGLASS_UP_MIN } from '@/lib/tree/hourglass';
import { PEDIGREE_BOXES, PEDIGREE_MAX_GENERATIONS, PEDIGREE_MIN_GENERATIONS, type PedigreeBoxes } from '@/lib/tree/pedigree';

/** The tree page's chart (#376): the card tree, the fan chart, the hourglass (#409) or the pedigree (#410). */
export type TreeChart = 'tree' | 'fan' | 'hourglass' | 'pedigree';
export const TREE_CHARTS = ['tree', 'fan', 'hourglass', 'pedigree'] as const satisfies readonly TreeChart[];

/** A stored whole number within [min, max], or null. */
function storedInt(key: string, min: number, max: number): number | null {
    const n = Number(localStorage.getItem(key));
    return localStorage.getItem(key) != null && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** A stored "Second name" choice, or null for none (also for anything unrecognised). */
function parseSecondNameType(value: string | null): TreeSecondNameType | null {
    return (TREE_SECOND_NAME_TYPES as readonly string[]).includes(value ?? '') ? value as TreeSecondNameType : null;
}

/** A stored "Under the name" choice; dates (today's cards) for anything unrecognised. */
function parseUnderName(value: string | null): TreeUnderName {
    return (TREE_UNDER_NAME as readonly string[]).includes(value ?? '') ? value as TreeUnderName : 'dates';
}

/** A stored Spacing choice (#249); Normal (today's gaps) for anything unrecognised. */
function parseSpacing(value: string | null): TreeSpacing {
    return (TREE_SPACINGS as readonly string[]).includes(value ?? '') ? value as TreeSpacing : 'normal';
}

/** Tree display preferences, loaded from localStorage on mount. */
export function useTreeDisplayPrefs() {
    const [colorblindMode, setColorblindModeState] = useState(false);
    const [showAgeIndicator, setShowAgeIndicatorState] = useState(false);
    const [showStatusMark, setShowStatusMarkState] = useState(true);
    const [secondNameType, setSecondNameTypeState] = useState<TreeSecondNameType | null>(null);
    const [underName, setUnderNameState] = useState<TreeUnderName>('dates');
    const [spacing, setSpacingState] = useState<TreeSpacing>('normal');
    const [arrangement, setArrangementState] = useState<TreeArrangement>('compact');
    const [showGaps, setShowGapsState] = useState(true);
    const [stepFamilies, setStepFamiliesState] = useState(false);
    const [stepChildren, setStepChildrenState] = useState(false);
    const [mutePartners, setMutePartnersState] = useState(false);
    const [chart, setChartState] = useState<TreeChart>('tree');
    const [fanShape, setFanShapeState] = useState<FanShape>('half');
    /** null = the device's default (5 generations, 4 on a phone). */
    const [fanGenerations, setFanGenerationsState] = useState<number | null>(null);
    const [fanColour, setFanColourState] = useState<FanColour>('lines');
    const [fanYears, setFanYearsState] = useState(true);
    const [fanSweep, setFanSweepState] = useState(FAN_HALF_SWEEP);
    /** The hourglass's generations up and down (#409); null = the device's default. */
    const [hourglassUp, setHourglassUpState] = useState<number | null>(null);
    const [hourglassDown, setHourglassDownState] = useState<number | null>(null);
    /** The pedigree's generations on screen (#410); null = the default. */
    const [pedigreeGenerations, setPedigreeGenerationsState] = useState<number | null>(null);
    const [pedigreeBoxes, setPedigreeBoxesState] = useState<PedigreeBoxes>('full');
    const [pedigreeNumbers, setPedigreeNumbersState] = useState(true);

    // Read persisted prefs after mount (server render + first client paint use the
    // defaults, so there is no hydration mismatch).
    useEffect(() => {
        function loadPrefs() {
            setColorblindModeState(localStorage.getItem('treeColorblindMode') === 'true');
            setShowAgeIndicatorState(localStorage.getItem('treeShowAgeIndicator') === 'true');
            // On unless turned off (#68), so trees look as they did before the switch.
            setShowStatusMarkState(localStorage.getItem('treeShowStatusMark') !== 'false');
            setSecondNameTypeState(parseSecondNameType(localStorage.getItem('treeSecondName')));
            setUnderNameState(parseUnderName(localStorage.getItem('treeUnderName')));
            setSpacingState(parseSpacing(localStorage.getItem('treeSpacing')));
            const storedArrangement = localStorage.getItem('treeArrangement');
            setArrangementState((TREE_ARRANGEMENTS as readonly string[]).includes(storedArrangement ?? '') ? storedArrangement as TreeArrangement : 'compact');
            setShowGapsState(localStorage.getItem('treeShowGaps') !== 'false');
            setStepFamiliesState(localStorage.getItem('treeStepFamilies') === 'true');
            setStepChildrenState(localStorage.getItem('treeStepChildren') === 'true');
            setMutePartnersState(localStorage.getItem('treeMutePartners') === 'true');
            const storedChart = localStorage.getItem('treeChart');
            setChartState((TREE_CHARTS as readonly string[]).includes(storedChart ?? '') ? storedChart as TreeChart : 'tree');
            setHourglassUpState(storedInt('treeHourglassUp', HOURGLASS_UP_MIN, HOURGLASS_UP_MAX));
            setHourglassDownState(storedInt('treeHourglassDown', HOURGLASS_DOWN_MIN, HOURGLASS_DOWN_MAX));
            setPedigreeGenerationsState(storedInt('treePedigreeGenerations', PEDIGREE_MIN_GENERATIONS, PEDIGREE_MAX_GENERATIONS));
            const boxes = localStorage.getItem('treePedigreeBoxes');
            setPedigreeBoxesState((PEDIGREE_BOXES as readonly string[]).includes(boxes ?? '') ? boxes as PedigreeBoxes : 'full');
            setPedigreeNumbersState(localStorage.getItem('treePedigreeNumbers') !== 'false');
            const shape = localStorage.getItem('treeFanShape');
            setFanShapeState((FAN_SHAPES as readonly string[]).includes(shape ?? '') ? shape as FanShape : 'half');
            const gens = Number(localStorage.getItem('treeFanGenerations'));
            setFanGenerationsState(Number.isInteger(gens) && gens >= FAN_MIN_GENERATIONS && gens <= FAN_MAX_GENERATIONS ? gens : null);
            const fanColourStored = localStorage.getItem('treeFanColour');
            setFanColourState((FAN_COLOURS as readonly string[]).includes(fanColourStored ?? '') ? fanColourStored as FanColour : 'lines');
            setFanYearsState(localStorage.getItem('treeFanYears') !== 'false');
            const sweep = Number(localStorage.getItem('treeFanSweep'));
            setFanSweepState(Number.isInteger(sweep) && sweep >= FAN_HALF_SWEEP && sweep <= FAN_HALF_SWEEP_MAX ? sweep : FAN_HALF_SWEEP);
            // Partners › One couple card (#248), dropped after 1.3.1-rc.2.
            localStorage.removeItem('treePartners');
            // Debug-only card styles with no switch anywhere, removed by #271.
            localStorage.removeItem('treeRoundedPhotos');
            localStorage.removeItem('treeGreyscaleMode');
        }
        loadPrefs();
    }, []);

    // "Show ages" lives in the tree's Display controls (#271); same per-device key
    // the old Options › Experimental switch wrote, so existing choices carry over.
    const setShowAgeIndicator = useCallback((value: boolean) => {
        setShowAgeIndicatorState(value);
        localStorage.setItem('treeShowAgeIndicator', String(value));
    }, []);

    // Branch shape markers; moved here from Options › Tree display, same per-device key.
    const setColorblindMode = useCallback((value: boolean) => {
        setColorblindModeState(value);
        localStorage.setItem('treeColorblindMode', String(value));
    }, []);

    // The living-status mark on the cards (#68): off hides only the mark, never a card.
    const setShowStatusMark = useCallback((value: boolean) => {
        setShowStatusMarkState(value);
        localStorage.setItem('treeShowStatusMark', String(value));
    }, []);

    // The second name line on vertical cards: a name type, or null for none (today's cards).
    const setSecondNameType = useCallback((value: TreeSecondNameType | null) => {
        setSecondNameTypeState(value);
        if (value) localStorage.setItem('treeSecondName', value);
        else localStorage.removeItem('treeSecondName');
    }, []);

    // The line under the name (#12): dates (today's cards) or one fact, per device.
    const setUnderName = useCallback((value: TreeUnderName) => {
        setUnderNameState(value);
        if (value === 'dates') localStorage.removeItem('treeUnderName');
        else localStorage.setItem('treeUnderName', value);
    }, []);

    // Spacing (#249): a layout input, per device; Normal is today's gaps.
    const setSpacing = useCallback((value: TreeSpacing) => {
        setSpacingState(value);
        if (value === 'normal') localStorage.removeItem('treeSpacing');
        else localStorage.setItem('treeSpacing', value);
    }, []);

    // Arrangement (#250): a layout input, per device; Compact is today's packing.
    const setArrangement = useCallback((value: TreeArrangement) => {
        setArrangementState(value);
        if (value === 'compact') localStorage.removeItem('treeArrangement');
        else localStorage.setItem('treeArrangement', value);
    }, []);

    // Empty parent slots in the Even ancestors chart: on unless turned off.
    const setShowGaps = useCallback((value: boolean) => {
        setShowGapsState(value);
        if (value) localStorage.removeItem('treeShowGaps');
        else localStorage.setItem('treeShowGaps', 'false');
    }, []);

    // A partner's other marriages drawn faded (#350): off unless turned on.
    const setStepFamilies = useCallback((value: boolean) => {
        setStepFamiliesState(value);
        if (value) localStorage.setItem('treeStepFamilies', 'true');
        else localStorage.removeItem('treeStepFamilies');
    }, []);

    // A person's own stepchildren, faded on dashed lines: off unless turned on.
    const setStepChildren = useCallback((value: boolean) => {
        setStepChildrenState(value);
        if (value) localStorage.setItem('treeStepChildren', 'true');
        else localStorage.removeItem('treeStepChildren');
    }, []);

    // Partner cards faded in descendants, so the bloodline reads alone: off unless turned on.
    const setMutePartners = useCallback((value: boolean) => {
        setMutePartnersState(value);
        if (value) localStorage.setItem('treeMutePartners', 'true');
        else localStorage.removeItem('treeMutePartners');
    }, []);

    // The fan chart (#376): which chart, and its own Display settings, per device.
    const setChart = useCallback((value: TreeChart) => {
        setChartState(value);
        if (value === 'tree') localStorage.removeItem('treeChart');
        else localStorage.setItem('treeChart', value);
    }, []);
    const setHourglassUp = useCallback((value: number) => {
        setHourglassUpState(value);
        localStorage.setItem('treeHourglassUp', String(value));
    }, []);
    const setHourglassDown = useCallback((value: number) => {
        setHourglassDownState(value);
        localStorage.setItem('treeHourglassDown', String(value));
    }, []);
    const setPedigreeGenerations = useCallback((value: number) => {
        setPedigreeGenerationsState(value);
        localStorage.setItem('treePedigreeGenerations', String(value));
    }, []);
    const setPedigreeBoxes = useCallback((value: PedigreeBoxes) => {
        setPedigreeBoxesState(value);
        if (value === 'full') localStorage.removeItem('treePedigreeBoxes');
        else localStorage.setItem('treePedigreeBoxes', value);
    }, []);
    const setPedigreeNumbers = useCallback((value: boolean) => {
        setPedigreeNumbersState(value);
        if (value) localStorage.removeItem('treePedigreeNumbers');
        else localStorage.setItem('treePedigreeNumbers', 'false');
    }, []);
    const setFanShape = useCallback((value: FanShape) => {
        setFanShapeState(value);
        if (value === 'half') localStorage.removeItem('treeFanShape');
        else localStorage.setItem('treeFanShape', value);
    }, []);
    const setFanGenerations = useCallback((value: number) => {
        setFanGenerationsState(value);
        localStorage.setItem('treeFanGenerations', String(value));
    }, []);
    const setFanColour = useCallback((value: FanColour) => {
        setFanColourState(value);
        if (value === 'lines') localStorage.removeItem('treeFanColour');
        else localStorage.setItem('treeFanColour', value);
    }, []);
    const setFanYears = useCallback((value: boolean) => {
        setFanYearsState(value);
        if (value) localStorage.removeItem('treeFanYears');
        else localStorage.setItem('treeFanYears', 'false');
    }, []);
    const setFanSweep = useCallback((value: number) => {
        setFanSweepState(value);
        if (value === FAN_HALF_SWEEP) localStorage.removeItem('treeFanSweep');
        else localStorage.setItem('treeFanSweep', String(value));
    }, []);

    return {
        chart, setChart, fanShape, setFanShape, fanGenerations, setFanGenerations,
        fanColour, setFanColour, fanYears, setFanYears, fanSweep, setFanSweep,
        hourglassUp, setHourglassUp, hourglassDown, setHourglassDown,
        pedigreeGenerations, setPedigreeGenerations, pedigreeBoxes, setPedigreeBoxes, pedigreeNumbers, setPedigreeNumbers,
        mutePartners, setMutePartners,
        stepFamilies, setStepFamilies,
        stepChildren, setStepChildren,
        showGaps, setShowGaps,
        arrangement, setArrangement,
        spacing, setSpacing,
        underName, setUnderName,
        colorblindMode, setColorblindMode, showAgeIndicator, setShowAgeIndicator, showStatusMark, setShowStatusMark,
        secondNameType, setSecondNameType,
    };
}
