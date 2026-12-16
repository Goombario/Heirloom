'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, ChevronRight, Copy, LinkIcon, Pencil, Plus, Printer, Target } from '@/lib/icons';
import { Sheet } from '@/app/components/ui/Sheet';
import { cx } from '@/app/components/ui';
import { useMenuKeyboard } from '@/app/components/ui/useMenuKeyboard';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { TreeCardLifespan } from '@/app/components/tree/TreeCardLifespan';
import type { TreeLifespan } from '@/app/components/tree/types';
import type { PersonMenuRequest } from '@/app/components/tree/usePersonMenuGestures';
import type { FamilyRole } from '@/app/people/view/mobile/familyLinks';

const RELATIVES: FamilyRole[] = ['parent', 'partner', 'child', 'sibling'];
const MENU_W = 256;

export interface TreePersonMenuActions {
    open: () => void;
    /** Focus here on the tree; Centre the fan here on the fan chart (absent for the fan's centre person). */
    focus?: () => void;
    /** Desktop only: Check relation (#256). */
    relate?: () => void;
    /** Editors only. */
    quickEdit?: () => void;
    addRelative?: (role: FamilyRole) => void;
    copyLink: () => void;
    /** Print a report… (#482): the report page on Person summary. */
    report?: () => void;
}

/**
 * A person card's menu on the tree (#257, option B): the name and dates, then
 * Open page, Focus here, Check relation, Quick edit, Add a relative › and
 * Print a report and Copy link. A popover at the pointer; a bottom sheet after a
 * long press on a phone. View only trees leave out the editing items. The fan
 * chart uses it too: no Check relation, and Focus here becomes Centre the fan here.
 */
export function TreePersonMenu({ request, name, lifespan, actions, focusLabel, onClose, onReopen }: {
    request: PersonMenuRequest;
    name: string;
    lifespan?: TreeLifespan;
    actions: TreePersonMenuActions;
    /** The focus item's words, when not "Focus here" (the fan chart's "Centre the fan here"). */
    focusLabel?: string;
    onClose: () => void;
    /** A right-click on another card while the menu is open opens that card's menu. */
    onReopen?: (req: PersonMenuRequest) => void;
}) {
    const phone = useIsMobile();
    if (request.via === 'touch' && phone) return <PersonSheet name={name} lifespan={lifespan} actions={actions} focusLabel={focusLabel} onClose={onClose} />;
    return <PersonPopover request={request} name={name} lifespan={lifespan} actions={actions} focusLabel={focusLabel} onClose={onClose} onReopen={onReopen} />;
}

function Header({ name, lifespan }: { name: string; lifespan?: TreeLifespan }) {
    return (
        <div className="grid px-3 pt-2 pb-2.5 border-b border-border-light mb-1">
            <span className="serif text-md font-semibold text-text truncate">{name}</span>
            {lifespan && (lifespan.birth || lifespan.death) && <TreeCardLifespan lifespan={lifespan} className="text-meta" />}
        </div>
    );
}

const itemClass = 'w-full flex items-center gap-2.5 min-h-9 px-3 rounded-lg border-0 bg-transparent text-left text-sm text-text cursor-pointer hover:bg-hover-surface focus-ring-inset';

function PersonPopover({ request, name, lifespan, actions, focusLabel, onClose, onReopen }: {
    request: PersonMenuRequest; name: string; lifespan?: TreeLifespan; actions: TreePersonMenuActions; focusLabel?: string; onClose: () => void;
    onReopen?: (req: PersonMenuRequest) => void;
}) {
    const t = useTranslations('treePersonMenu');
    const tr = useTranslations('reports');
    const menuRef = useRef<HTMLDivElement>(null);
    const subRef = useRef<HTMLDivElement>(null);
    const addRef = useRef<HTMLButtonElement>(null);
    const [sub, setSubOpen] = useState(false);
    const [subTop, setSubTop] = useState(0);
    // The submenu lines up with Add a relative, measured as it opens.
    const setSub = (next: boolean | ((was: boolean) => boolean)) => {
        if (addRef.current) setSubTop(addRef.current.offsetTop - 6);
        setSubOpen(next);
    };
    const [pos, setPos] = useState({ left: request.x, top: request.y });

    const close = (returnFocus: boolean) => {
        onClose();
        if (returnFocus) (request.card.closest<HTMLElement>('.react-flow__node') ?? request.card).focus();
    };
    const onKey = useMenuKeyboard({ open: true, menuRef, onClose: close });
    const onSubKey = useMenuKeyboard({ open: sub, menuRef: subRef, onClose: (back) => { setSub(false); if (back) addRef.current?.focus(); } });

    // Kept on screen: flipped left or up where it would run off an edge.
    useLayoutEffect(() => {
        const el = menuRef.current?.parentElement;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const left = Math.max(8, Math.min(request.x, window.innerWidth - r.width - 8));
        const top = request.y + r.height > window.innerHeight - 8 ? Math.max(8, request.y - r.height) : request.y;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- measured after layout, before paint
        setPos({ left, top });
    }, [request.x, request.y]);

    // The click-away layer covers the tree, so a right-click on it means the card
    // underneath: that card's menu replaces this one, as a browser menu would.
    const reopenUnder = (e: React.MouseEvent) => {
        const card = document.elementsFromPoint(e.clientX, e.clientY)
            .map((el) => el.closest<HTMLElement | SVGElement>('[data-person-id]'))
            .find((el): el is HTMLElement | SVGElement => el != null);
        const personId = card ? Number(card.dataset.personId) : 0;
        if (!card || !personId || !onReopen) { close(false); return; }
        onReopen({ personId, x: e.clientX, y: e.clientY, via: 'pointer', card });
    };

    const run = (fn: () => void) => () => { onClose(); fn(); };
    const subLeft = pos.left + MENU_W + 4 + 200 > window.innerWidth;

    return (
        <>
            <div className="fixed inset-0 z-[70]" aria-hidden="true" onPointerDown={(e) => { if (e.button !== 2) close(false); }} onContextMenu={(e) => { e.preventDefault(); reopenUnder(e); }} />
            <div className="fixed z-[71]" style={{ left: pos.left, top: pos.top, width: MENU_W }}>
                <div ref={menuRef} role="menu" aria-label={t('menu_label', { name })}
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowRight' && document.activeElement === addRef.current) { e.preventDefault(); setSub(true); return; }
                        if ((e.key === 'f' || e.key === 'F') && actions.focus && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); run(actions.focus)(); return; }
                        onKey(e);
                    }}
                    className="tree-person-menu">
                    <Header name={name} lifespan={lifespan} />
                    <Item icon={<ArrowUpRight className="w-4 h-4" />} label={t('open_page')} onSelect={run(actions.open)} />
                    {actions.focus && <Item icon={<Target className="w-4 h-4" />} label={focusLabel ?? t('focus_here')} onSelect={run(actions.focus)} />}
                    {actions.relate && <Item icon={<LinkIcon className="w-4 h-4" />} label={t('relate')} onSelect={run(actions.relate)} />}
                    {(actions.quickEdit || actions.addRelative) && <div role="separator" className="my-1 h-px bg-border-light" />}
                    {actions.quickEdit && <Item icon={<Pencil className="w-4 h-4" />} label={t('quick_edit')} onSelect={run(actions.quickEdit)} />}
                    {actions.addRelative && (
                        <button ref={addRef} type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" aria-expanded={sub}
                            onClick={() => setSub((s) => !s)} onPointerEnter={() => setSub(true)}
                            className={cx(itemClass, sub && 'bg-surface-2')}>
                            <Plus className="w-4 h-4 text-text-muted shrink-0" aria-hidden="true" />
                            <span className="flex-1">{t('add_relative')}</span>
                            <ChevronRight className="w-4 h-4 text-text-muted" aria-hidden="true" />
                        </button>
                    )}
                    <div role="separator" className="my-1 h-px bg-border-light" />
                    {actions.report && <Item icon={<Printer className="w-4 h-4" />} label={tr('menu_print_report')} onSelect={run(actions.report)} />}
                    <Item icon={<Copy className="w-4 h-4" />} label={t('copy_link')} onSelect={run(actions.copyLink)} />
                </div>
                {sub && actions.addRelative && (
                    <div ref={subRef} role="menu" aria-label={t('add_relative')}
                        onKeyDown={(e) => {
                            if (e.key === 'ArrowLeft') { e.preventDefault(); setSub(false); addRef.current?.focus(); return; }
                            onSubKey(e);
                        }}
                        className="tree-person-menu absolute w-[200px]"
                        style={{ top: subTop, ...(subLeft ? { right: MENU_W + 4 } : { left: MENU_W + 4 }) }}>
                        {RELATIVES.map((role) => (
                            <Item key={role} label={t(`role_${role}`)} onSelect={run(() => actions.addRelative?.(role))} />
                        ))}
                    </div>
                )}
            </div>
        </>
    );
}

function Item({ icon, label, onSelect }: { icon?: React.ReactNode; label: string; onSelect: () => void }) {
    return (
        <button type="button" role="menuitem" tabIndex={-1} onClick={onSelect} className={itemClass}>
            {icon && <span className="text-text-muted shrink-0 grid" aria-hidden="true">{icon}</span>}
            <span className="flex-1 min-w-0 truncate">{label}</span>
        </button>
    );
}

function PersonSheet({ name, lifespan, actions, focusLabel, onClose }: { name: string; lifespan?: TreeLifespan; actions: TreePersonMenuActions; focusLabel?: string; onClose: () => void }) {
    const t = useTranslations('treePersonMenu');
    const [open, setOpen] = useState(true);
    // The sheet animates shut, then the menu unmounts.
    const shut = (then?: () => void) => { setOpen(false); setTimeout(() => { onClose(); then?.(); }, 250); };
    const row = (label: string, icon: React.ReactNode, fn: () => void) => (
        <button type="button" onClick={() => shut(fn)} className="w-full flex items-center gap-3 min-h-11 px-3 rounded-xl border-0 bg-transparent text-left text-base text-text cursor-pointer hover:bg-hover-surface focus-ring-inset">
            <span className="text-text-muted grid" aria-hidden="true">{icon}</span>{label}
        </button>
    );
    return (
        <Sheet open={open} onClose={() => shut()} title={name}>
            <div className="grid gap-0.5 pb-2">
                {lifespan && (lifespan.birth || lifespan.death) && <div className="px-3 pb-2"><TreeCardLifespan lifespan={lifespan} className="text-sm" /></div>}
                {row(t('open_page'), <ArrowUpRight className="w-[18px] h-[18px]" />, actions.open)}
                {actions.focus && row(focusLabel ?? t('focus_here'), <Target className="w-[18px] h-[18px]" />, actions.focus)}
                {actions.quickEdit && row(t('quick_edit'), <Pencil className="w-[18px] h-[18px]" />, actions.quickEdit)}
                {actions.addRelative && (
                    <div role="group" aria-label={t('add_relative')} className="grid gap-0.5 mt-1 pt-2 border-t border-border-light">
                        <span className="eyebrow px-3 pb-1">{t('add_relative')}</span>
                        {RELATIVES.map((role) => <div key={role}>{row(t(`role_${role}`), <Plus className="w-[18px] h-[18px]" />, () => actions.addRelative?.(role))}</div>)}
                    </div>
                )}
                <div className="mt-1 pt-1 border-t border-border-light">{row(t('copy_link'), <Copy className="w-[18px] h-[18px]" />, actions.copyLink)}</div>
            </div>
        </Sheet>
    );
}
