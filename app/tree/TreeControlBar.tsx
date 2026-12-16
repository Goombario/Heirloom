'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button, SegmentedControl, cx } from '@/app/components/ui';
import { useMenuKeyboard } from '@/app/components/ui/useMenuKeyboard';
import PersonAvatar from '@/app/components/PersonAvatar';
import { useTree } from '@/app/contexts/TreeContext';
import { ArrowDownFromLine, ArrowUpToLine, Check, ChevronDown, Crosshair, Download, Printer, Target } from '@/lib/icons';
import type { TreeChart } from './useTreeDisplayPrefs';
import { initialsFromName } from '@/lib/utils/initials';
import { TreeDisplayControls, type TreeDisplayProps } from './TreeDisplayControls';
import { TreeFindField } from './TreeFindField';
import { chartDirectionRule, type TreeMode, type TreePersonInfo } from './tree-page-helpers';
import type { useTreeSearch } from './useTreeSearch';

/** What the bar shows of the person the tree is built around. */
export interface TreeRootFace {
    photoMediaId: number | null;
    focalX?: number;
    focalY?: number;
    focalRadius?: number | null;
    sex?: string | null;
}

/**
 * The desktop tree's one control bar (#71), lg and up: an ink navy strip under the
 * top nav that holds every control, so there is no left rail. Find and Export on
 * the left, then the person the tree is built around with Bring into view, then the
 * direction switch and the Display menu on the right. No page title: the tree
 * switcher in the top nav already names the tree.
 */
export function TreeControlBar({
    mode, ready, canViewDescendants, canViewAncestors, canFocus, onModeChange,
    currentPersonInfo, rootFace, onBringIntoView, canExport, onExport, onPrint, isExporting, selectedRootId, search, display,
}: {
    mode: TreeMode;
    ready: boolean;
    canViewDescendants: boolean;
    canViewAncestors: boolean;
    canFocus: boolean;
    onModeChange: (m: TreeMode) => void;
    currentPersonInfo: TreePersonInfo | undefined;
    rootFace: TreeRootFace | null;
    onBringIntoView: () => void;
    canExport: boolean;
    onExport: () => void;
    /** PDF or print (#410 X1). */
    onPrint: () => void;
    isExporting: boolean;
    selectedRootId: number | null;
    search: ReturnType<typeof useTreeSearch>;
    display: TreeDisplayProps;
}) {
    const t = useTranslations('treeView');
    const tn = useTranslations('nav');
    const { activeTreeId } = useTree();
    const iconClass = 'w-4 h-4';
    // A chart that can't follow a direction disables it with the reason (#376 P1, #409, #410).
    const rule = chartDirectionRule(display.chart);
    const off = (m: TreeMode) => rule.blocked.includes(m);
    const why = (m: TreeMode, fallback: string) => (off(m) && rule.reason ? t(rule.reason) : fallback);
    const modeOptions = [
        { v: 'descendants', l: t('root_view'), icon: <ArrowDownFromLine className={iconClass} />, can: canViewDescendants && !off('descendants'), why: why('descendants', t('no_descendants_tooltip')) },
        { v: 'ancestors', l: t('leaf_view'), icon: <ArrowUpToLine className={iconClass} />, can: (canViewAncestors || rule.blocked.length > 0) && !off('ancestors'), why: why('ancestors', t('no_ancestors_tooltip')) },
        { v: 'focus', l: t('focus_view'), icon: <Target className={iconClass} />, can: canFocus && !off('focus'), why: why('focus', t('no_focus_tooltip')) },
    ].map(({ can, why, ...o }) => ({
        ...o,
        // Say why only once the data can actually say so (#751).
        title: ready && !can ? why : undefined,
        disabled: !(ready && can),
    }));
    const exportLabel = isExporting ? t('exporting') : t('export');

    return (
        <div className="dark-island tree-control-bar shrink-0 px-4 py-2 bg-[color:var(--color-hero-bg)]">
            <h1 className="sr-only">{tn('tree')}</h1>
            <div className="flex items-center gap-2.5 min-w-0">
                <TreeFindField search={search} ready={ready} selectedRootId={selectedRootId} variant="bar" />
                {canExport && <ExportMenu label={exportLabel} disabled={isExporting || !ready} onImage={onExport} onPrint={onPrint} />}

                <span className="h-6 w-px shrink-0 bg-[color:var(--color-border)] mx-1" aria-hidden="true" />

                {currentPersonInfo && (
                    <div className="flex items-center gap-2 min-w-0">
                        <PersonAvatar
                            as="span"
                            size={30}
                            mediaId={rootFace?.photoMediaId ?? null}
                            focalX={rootFace?.focalX}
                            focalY={rootFace?.focalY}
                            focalRadius={rootFace?.focalRadius ?? undefined}
                            sex={rootFace?.sex ?? null}
                            initials={initialsFromName(currentPersonInfo.name)}
                            name={currentPersonInfo.name}
                            treeId={activeTreeId}
                            className="shrink-0"
                        />
                        <span className="text-sm font-medium text-text truncate">{currentPersonInfo.name}</span>
                        {/* The label never carries the name, so the button keeps its size. */}
                        <Button
                            variant="outline"
                            size="sm"
                            className="shrink-0 rounded-full! whitespace-nowrap"
                            icon={<Crosshair className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={onBringIntoView}
                            disabled={!ready}
                            title={t('bring_into_view_tip', { name: currentPersonInfo.name })}
                        >
                            {t('bring_into_view')}
                        </Button>
                    </div>
                )}

                <div className="flex-1" />

                {display.onChartChange && <ChartMenu chart={display.chart} onChange={display.onChartChange} disabled={!ready} />}
                <SegmentedControl
                    className="shrink-0 [&_button]:whitespace-nowrap"
                    aria-label={t('direction')}
                    value={rule.blocked.includes(mode) ? '' : mode}
                    onChange={(v) => onModeChange(v as TreeMode)}
                    options={modeOptions}
                />
                <DisplayMenu display={{ ...display, onChartChange: undefined }} />
            </div>
        </div>
    );
}

/** Display ⌄: Layout, Depth and Show ages in a white popover anchored at its right edge. */
function DisplayMenu({ display }: { display: TreeDisplayProps }) {
    const t = useTranslations('treeView');
    return (
        <DisplayPopover label={t('display')} title={t('display_title')}>
            <TreeDisplayControls {...display} />
        </DisplayPopover>
    );
}

/**
 * The strip's Display ⌄ button and its white popover, anchored at its right edge.
 * The tree's settings use it, and the report page's options (#482).
 */
export function DisplayPopover({ label, title, children }: { label: string; title: string; children: React.ReactNode }) {
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const panelId = useId();

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (trigger.current?.contains(target) || panel.current?.contains(target)) return;
            // A dropdown inside the panel (Second name) portals its list to <body>;
            // picking from it is still inside the menu.
            if (target instanceof Element && target.closest('[role="listbox"]')) return;
            setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            setOpen(false);
            trigger.current?.focus();
        };
        const onResize = () => setOpen(false);
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey);
        window.addEventListener('resize', onResize);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', onResize);
        };
    }, [open]);

    return (
        <>
            <button
                ref={trigger}
                type="button"
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                aria-haspopup="dialog"
                onClick={() => {
                    if (open) { setOpen(false); return; }
                    const r = trigger.current?.getBoundingClientRect();
                    if (r) setPos({ top: r.bottom + 6, right: window.innerWidth - r.right });
                    setOpen(true);
                }}
                className={cx(
                    'inline-flex items-center gap-1.5 min-h-8 px-3 shrink-0 rounded-btn border border-[color:var(--color-control-border)] text-meta font-medium text-text cursor-pointer hover:bg-surface-2 focus-ring',
                    open && 'bg-surface-2',
                )}
            >
                {label}
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            {open && pos && createPortal(
                <div
                    ref={panel}
                    id={panelId}
                    role="dialog"
                    aria-label={title}
                    className="fixed z-50 w-72 flex flex-col gap-4 rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-float)] text-text"
                    style={{ top: pos.top, right: pos.right }}
                >
                    {children}
                </div>,
                document.body,
            )}
        </>
    );
}

/** Mini fan glyph: rings over one person (#376). */
function FanIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
            <path d="M2 13a6 6 0 0 1 12 0M5 13a3 3 0 0 1 6 0M8 7v3M3.8 8.8l2.1 2.1M12.2 8.8l-2.1 2.1" />
        </svg>
    );
}

/** Mini hourglass glyph: a half fan over a card and its children (#409). */
function HourglassIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.5 7a5.5 5.5 0 0 1 11 0Z" />
            <rect x="5.5" y="8.5" width="5" height="2.6" rx=".8" />
            <path d="M8 11.1V12.6M4 14.5V12.6H12V14.5" />
        </svg>
    );
}

/** Mini pedigree glyph: one box, then two, to the right (#410). */
function PedigreeIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="1" y="6.5" width="5" height="3" rx=".8" />
            <rect x="10" y="1.5" width="5" height="3" rx=".8" />
            <rect x="10" y="11.5" width="5" height="3" rx=".8" />
            <path d="M6 8H8M8 3V13M8 3H10M8 13H10" />
        </svg>
    );
}

/** Mini card tree glyph. */
function CardTreeIcon({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="5.5" y="1.5" width="5" height="3.5" rx="1" />
            <rect x="1.5" y="11" width="5" height="3.5" rx="1" />
            <rect x="9.5" y="11" width="5" height="3.5" rx="1" />
            <path d="M8 5V8M4 11V8H12V11" />
        </svg>
    );
}

/**
 * Chart ⌄ (#376 P1): the drawing, kept apart from the direction it follows, so a
 * later chart is one more row here. A radio menu anchored under its trigger.
 */
function ChartMenu({ chart, onChange, disabled }: { chart: TreeChart; onChange: (c: TreeChart) => void; disabled: boolean }) {
    const t = useTranslations('treeView');
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const menuId = useId();
    const close = (returnFocus: boolean) => {
        setOpen(false);
        if (returnFocus) trigger.current?.focus();
    };
    const onMenuKey = useMenuKeyboard({ open, menuRef: menu, onClose: close });

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (trigger.current?.contains(target) || menu.current?.contains(target)) return;
            setOpen(false);
        };
        const onResize = () => setOpen(false);
        document.addEventListener('pointerdown', onDown);
        window.addEventListener('resize', onResize);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            window.removeEventListener('resize', onResize);
        };
    }, [open]);

    const items: { v: TreeChart; l: string; d: string; icon: React.ReactNode }[] = [
        { v: 'tree', l: t('chart_tree'), d: t('chart_tree_desc'), icon: <CardTreeIcon className="w-4 h-4 mt-0.5 shrink-0" /> },
        { v: 'fan', l: t('chart_fan'), d: t('chart_fan_desc'), icon: <FanIcon className="w-4 h-4 mt-0.5 shrink-0" /> },
        { v: 'hourglass', l: t('chart_hourglass'), d: t('chart_hourglass_desc'), icon: <HourglassIcon className="w-4 h-4 mt-0.5 shrink-0" /> },
        { v: 'pedigree', l: t('chart_pedigree'), d: t('chart_pedigree_desc'), icon: <PedigreeIcon className="w-4 h-4 mt-0.5 shrink-0" /> },
    ];
    const current = items.find((i) => i.v === chart) ?? items[0];

    return (
        <>
            <button
                ref={trigger}
                type="button"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                aria-haspopup="menu"
                aria-label={`${t('chart')}: ${current.l}`}
                disabled={disabled}
                onClick={() => {
                    if (open) { setOpen(false); return; }
                    const r = trigger.current?.getBoundingClientRect();
                    if (r) setPos({ top: r.bottom + 6, right: window.innerWidth - r.right });
                    setOpen(true);
                }}
                className={cx(
                    'inline-flex items-center gap-1.5 min-h-8 px-3 shrink-0 rounded-btn border border-[color:var(--color-control-border)] text-meta font-medium text-text cursor-pointer whitespace-nowrap hover:bg-surface-2 focus-ring disabled:opacity-50 disabled:cursor-not-allowed',
                    open && 'bg-surface-2',
                )}
            >
                {chart === 'fan' ? <FanIcon className="w-4 h-4" /> : chart === 'hourglass' ? <HourglassIcon className="w-4 h-4" /> : chart === 'pedigree' ? <PedigreeIcon className="w-4 h-4" /> : <CardTreeIcon className="w-4 h-4" />}
                {current.l}
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            {open && pos && createPortal(
                <div
                    ref={menu}
                    id={menuId}
                    role="menu"
                    aria-label={t('chart')}
                    onKeyDown={onMenuKey}
                    className="fixed z-50 w-72 flex flex-col gap-0.5 rounded-lg border border-border bg-card p-1.5 shadow-[var(--shadow-float)] text-text"
                    style={{ top: pos.top, right: pos.right }}
                >
                    {items.map((i) => (
                        <button
                            key={i.v}
                            type="button"
                            role="menuitemradio"
                            aria-checked={i.v === chart}
                            tabIndex={-1}
                            onClick={() => { onChange(i.v); close(true); }}
                            className={cx(
                                'flex items-start gap-2.5 w-full text-left rounded-md px-2.5 py-2 cursor-pointer hover:bg-hover-surface focus-ring-inset',
                                i.v === chart && 'bg-surface-2',
                            )}
                        >
                            {i.icon}
                            <span className="flex-1 min-w-0">
                                <span className="block text-sm font-semibold">{i.l}</span>
                                <span className="block text-meta text-text-muted">{i.d}</span>
                            </span>
                            {i.v === chart && <Check className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />}
                        </button>
                    ))}
                </div>,
                document.body,
            )}
        </>
    );
}

/**
 * Export (#410 X1): the picture as before, or PDF or print with paper, pages and a
 * title block. A menu anchored under the bar's export button.
 */
function ExportMenu({ label, disabled, onImage, onPrint }: { label: string; disabled: boolean; onImage: () => void; onPrint: () => void }) {
    const t = useTranslations('treeView');
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const menuId = useId();
    const close = (returnFocus: boolean) => {
        setOpen(false);
        if (returnFocus) trigger.current?.focus();
    };
    const onMenuKey = useMenuKeyboard({ open, menuRef: menu, onClose: close });

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (trigger.current?.contains(target) || menu.current?.contains(target)) return;
            setOpen(false);
        };
        const onResize = () => setOpen(false);
        document.addEventListener('pointerdown', onDown);
        window.addEventListener('resize', onResize);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            window.removeEventListener('resize', onResize);
        };
    }, [open]);

    const items = [
        { key: 'image', l: t('export_image'), d: t('export_image_desc'), icon: <Download className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />, run: onImage },
        { key: 'print', l: t('export_print'), d: t('export_print_desc'), icon: <Printer className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />, run: onPrint },
    ];

    return (
        <>
            <button
                ref={trigger}
                type="button"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                aria-haspopup="menu"
                aria-label={label}
                title={label}
                disabled={disabled}
                onClick={() => {
                    if (open) { setOpen(false); return; }
                    const r = trigger.current?.getBoundingClientRect();
                    if (r) setPos({ top: r.bottom + 6, left: r.left });
                    setOpen(true);
                }}
                className={cx(
                    'grid place-items-center w-8 h-8 shrink-0 rounded-btn border border-[color:var(--color-control-border)] text-text cursor-pointer hover:bg-surface-2 focus-ring disabled:opacity-50 disabled:cursor-not-allowed',
                    open && 'bg-surface-2',
                )}
            >
                <Download className="w-4 h-4" aria-hidden="true" />
            </button>
            {open && pos && createPortal(
                <div
                    ref={menu}
                    id={menuId}
                    role="menu"
                    aria-label={t('export')}
                    onKeyDown={onMenuKey}
                    className="fixed z-50 w-72 flex flex-col gap-0.5 rounded-lg border border-border bg-card p-1.5 shadow-[var(--shadow-float)] text-text"
                    style={{ top: pos.top, left: pos.left }}
                >
                    {items.map((i) => (
                        <button
                            key={i.key}
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            onClick={() => { close(false); i.run(); }}
                            className="flex items-start gap-2.5 w-full text-left rounded-md px-2.5 py-2 cursor-pointer hover:bg-hover-surface focus-ring-inset"
                        >
                            {i.icon}
                            <span className="flex-1 min-w-0">
                                <span className="block text-sm font-semibold">{i.l}</span>
                                <span className="block text-meta text-text-muted">{i.d}</span>
                            </span>
                        </button>
                    ))}
                </div>,
                document.body,
            )}
        </>
    );
}
