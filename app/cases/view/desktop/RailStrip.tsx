'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { BookOpen, Info, Layers, ListChecks } from '@/lib/icons';
import { cx } from '@/app/components/ui';
import type { RailPart } from './LeadsRail';

const NARROW = '(max-width: 1199px)';

function subscribe(onChange: () => void) {
    const mq = window.matchMedia?.(NARROW);
    mq?.addEventListener('change', onChange);
    return () => mq?.removeEventListener('change', onChange);
}

/** Whether the workspace is below 1200 wide, where the leads column folds to its icon strip (#313). */
export function useNarrowWorkspace(): boolean {
    return useSyncExternalStore(subscribe, () => window.matchMedia?.(NARROW).matches ?? false, () => false);
}

const PARTS: Array<{ part: RailPart; icon: typeof ListChecks; key: string }> = [
    { part: 'leads', icon: ListChecks, key: 'leads' },
    { part: 'case', icon: Layers, key: 'strip_evidence' },
    { part: 'about', icon: Info, key: 'about_case' },
    { part: 'sources', icon: BookOpen, key: 'case_sources' },
];

/**
 * The leads column folded to a 56 px strip below 1200 wide (#313, L1): Leads,
 * Case evidence, About this case and Sources. Each icon opens its part as a
 * panel over the lead; Esc or a click outside closes it, and focus goes back to
 * the icon. `render` draws the part inside the panel; `close` lets a pick in it
 * (opening a lead) fold the panel away.
 */
export function RailStrip({ render }: { render: (part: RailPart, close: () => void) => React.ReactNode }) {
    const t = useTranslations('caseResearch');
    const [open, setOpen] = useState<RailPart | null>(null);
    const wrapRef = useRef<HTMLDivElement>(null);
    const iconRefs = useRef<Partial<Record<RailPart, HTMLButtonElement | null>>>({});

    const close = (refocus = true) => {
        const was = open;
        setOpen(null);
        if (refocus && was) iconRefs.current[was]?.focus();
    };

    // A pick inside the panel (opening a lead) folds it without moving focus back.
    const fold = useCallback(() => setOpen(null), []);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const target = e.target as Element;
            // Menus and lists the panel opens portal to <body>; a pick there is inside it.
            if (wrapRef.current?.contains(target) || target.closest?.('[role="listbox"],[role="menu"],[role="dialog"]')) return;
            setOpen(null);
        };
        document.addEventListener('pointerdown', onDown);
        return () => document.removeEventListener('pointerdown', onDown);
    }, [open]);

    const current = PARTS.find((p) => p.part === open);
    return (
        <div ref={wrapRef} className="research-ws__strip"
            onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(); } }}>
            <div role="toolbar" aria-orientation="vertical" aria-label={t('rail_label')} className="grid gap-1 justify-items-center">
                {PARTS.map(({ part, icon: Icon, key }) => (
                    <button key={part} ref={(el) => { iconRefs.current[part] = el; }} type="button"
                        aria-label={t(key)} title={t(key)} aria-expanded={open === part}
                        onClick={() => setOpen((o) => (o === part ? null : part))}
                        className={cx('research-ws__strip-btn focus-ring', open === part && 'is-open')}>
                        <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                    </button>
                ))}
            </div>
            {open && current && (
                <div role="dialog" aria-label={t(current.key)} className="research-ws__strip-panel scroll-area">
                    {render(open, fold)}
                </div>
            )}
        </div>
    );
}

const JOURNAL_KEY = 'caseJournalCollapsed';
const journalListeners = new Set<() => void>();
// Where storage is blocked, the choice holds for this visit only.
let journalMemory = false;

function readCollapsed(): boolean {
    try { return localStorage.getItem(JOURNAL_KEY) === '1'; } catch { return journalMemory; }
}

/** Whether the workspace journal is folded to its strip, remembered on the device (#313). */
export function useJournalCollapsed(): [boolean, (next: boolean) => void] {
    const collapsed = useSyncExternalStore(
        (cb) => { journalListeners.add(cb); return () => { journalListeners.delete(cb); }; },
        readCollapsed,
        () => false,
    );
    const set = (next: boolean) => {
        journalMemory = next;
        try { if (next) localStorage.setItem(JOURNAL_KEY, '1'); else localStorage.removeItem(JOURNAL_KEY); } catch { /* blocked: journalMemory holds it */ }
        journalListeners.forEach((cb) => cb());
    };
    return [collapsed, set];
}
