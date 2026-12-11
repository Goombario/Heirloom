'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, Network, Search, X } from '@/lib/icons';
import { Card, Lifespan, ScrollArea, buttonClass, cx, fieldClass } from '@/app/components/ui';
import PersonAvatar from '@/app/components/PersonAvatar';
import { useFocusTrap } from '@/app/hooks/useFocusTrap';
import { intentProps } from '@/app/components/intent';
import { prefetchPerson } from '../personCache';
import { countTreeDescendants, descendantLinkMark, summarizeDescendants, type DescendantsTreeNode } from '../derive';

interface DescendantsDrawerProps {
    /** The person's display name, for the eyebrow. */
    personName: string;
    personId: number;
    treeId: number | null;
    tree: DescendantsTreeNode | null;
    loading: boolean;
    maxGenerations: number;
    onClose: () => void;
}

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

/**
 * The desktop descendants drawer (#471, direction A "Branch cards"): the evidence
 * sidebar's shell (#448) with one white card per child. A card opens to show that
 * branch as an indented outline. The phone keeps its full-height sheet.
 */
export function DescendantsDrawer({ personName, personId, treeId, tree, loading, maxGenerations, onClose }: DescendantsDrawerProps) {
    const t = useTranslations('personDetail');
    const trapRef = useFocusTrap<HTMLDivElement>();
    const [visible, setVisible] = useState(false);
    const [filter, setFilter] = useState('');
    const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());

    useEffect(() => {
        const id = requestAnimationFrame(() => setVisible(true));
        return () => cancelAnimationFrame(id);
    }, []);

    const handleClose = useCallback(() => {
        setVisible(false);
        setTimeout(onClose, 280);
    }, [onClose]);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === 'Escape') handleClose();
        }
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [handleClose]);

    const children = useMemo(() => tree?.children ?? [], [tree]);
    const summary = useMemo(() => (tree ? summarizeDescendants(tree, maxGenerations) : null), [tree, maxGenerations]);
    const query = filter.trim().toLowerCase();

    function matches(node: DescendantsTreeNode, depth: number): boolean {
        if (!query) return true;
        if (depth > maxGenerations) return false;
        if (node.name.toLowerCase().includes(query)) return true;
        return (node.children ?? []).some(c => matches(c, depth + 1));
    }

    const branchIds = children.filter(c => (c.children ?? []).length > 0).map(c => c.id);
    const allOpen = branchIds.length > 0 && branchIds.every(id => open.has(id));

    function toggle(id: number) {
        setOpen(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    }

    function mark(node: DescendantsTreeNode) {
        const m = descendantLinkMark(node);
        if (!m) return null;
        return (
            // A descriptive fact, so a muted word, not a tag (app/CLAUDE.md).
            <span className="font-sans text-meta font-normal text-text-muted"> · {t(`descendants_mark_${m}`)}</span>
        );
    }

    function plus(count: number) {
        if (count <= 0) return null;
        return (
            <span className="shrink-0 font-mono text-meta text-text-muted" title={t('descendant_count_title', { count })}>
                +{count}
            </span>
        );
    }

    function lifespan(node: DescendantsTreeNode) {
        if (!node.lifespan) return null;
        return (
            <Lifespan preformatted tone="evidence" birth={node.lifespan.birth} death={node.lifespan.death}
                status={node.lifespan.deceased ? 'deceased' : undefined} className="text-meta" />
        );
    }

    function avatar(node: DescendantsTreeNode, size: number) {
        return (
            <PersonAvatar as="span" size={size} decorative name={node.name} treeId={treeId} sex={node.sex}
                mediaId={node.photoMediaId} focalX={node.focalX} focalY={node.focalY} focalRadius={node.focalRadius}
                initials={initialsOf(node.name)} />
        );
    }

    const personLink = (node: DescendantsTreeNode) => ({
        href: `/people/view?id=${node.id}`,
        ...intentProps(() => prefetchPerson(node.id, treeId)),
    });

    /** An outline row inside an open card: grandchildren and on. */
    function renderRow(node: DescendantsTreeNode, depth: number): React.ReactNode {
        if (depth > maxGenerations || !matches(node, depth)) return null;
        const kids = (node.children ?? []).filter(c => matches(c, depth + 1));
        return (
            <li key={node.id} className={depth > 2 ? 'ml-[18px] border-0 border-l border-solid border-border pl-3' : undefined}>
                <Link {...personLink(node)}
                    className="flex items-center gap-2.5 rounded-btn px-2 py-1.5 no-underline text-text hover:bg-hover-surface focus-ring">
                    {avatar(node, 26)}
                    <span className="min-w-0 flex-1 grid">
                        <span className="text-base font-medium truncate">{node.name}{mark(node)}</span>
                        {lifespan(node)}
                    </span>
                    {plus(countTreeDescendants(node))}
                </Link>
                {depth < maxGenerations && kids.length > 0 && (
                    <ul className="m-0 list-none p-0">{kids.map(k => renderRow(k, depth + 1))}</ul>
                )}
            </li>
        );
    }

    /** A child's card: the branch head, and its outline when open. */
    function renderCard(node: DescendantsTreeNode) {
        if (!matches(node, 1)) return null;
        const kids = (node.children ?? []).filter(c => matches(c, 2));
        const hasKids = (node.children ?? []).length > 0;
        // A filter opens every card that holds a match below its head.
        const isOpen = hasKids && (query ? kids.length > 0 : open.has(node.id));
        const partners = (node.spouses ?? []).map(s => s.name).filter(Boolean);
        const panelId = `descendants-branch-${node.id}`;
        return (
            <li key={node.id}>
              <Card pad={false} className="overflow-hidden shadow-none">
                <div className="flex items-center gap-3 py-3 pl-4 pr-2">
                    {avatar(node, 38)}
                    <div className="min-w-0 flex-1 grid gap-px">
                        <Link {...personLink(node)} className="serif text-md font-semibold leading-snug text-text no-underline hover:underline focus-ring rounded-sm truncate">
                            {node.name}{mark(node)}
                        </Link>
                        <div className="text-meta text-text-secondary truncate">
                            {lifespan(node)}
                            {node.lifespan && partners.length > 0 && ' · '}
                            {partners.length > 0 && t('descendants_with_partner', { names: partners.join(', ') })}
                        </div>
                    </div>
                    {plus(countTreeDescendants(node))}
                    {hasKids ? (
                        <button type="button" onClick={() => toggle(node.id)} disabled={Boolean(query)}
                            aria-expanded={isOpen} aria-controls={panelId}
                            aria-label={t(isOpen ? 'descendants_collapse_branch' : 'descendants_expand_branch', { name: node.name })}
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-btn border-0 bg-transparent text-text-muted hover:bg-hover-surface hover:text-text cursor-pointer focus-ring disabled:cursor-default">
                            {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                        </button>
                    ) : <span aria-hidden="true" className="w-8 shrink-0" />}
                </div>
                {isOpen && (
                    <ul id={panelId} className="m-0 list-none border-0 border-t border-solid border-border px-2.5 pt-1.5 pb-2.5">
                        {kids.map(k => renderRow(k, 2))}
                    </ul>
                )}
              </Card>
            </li>
        );
    }

    const shown = children.filter(c => matches(c, 1));
    const range = summary?.firstYear != null && summary.lastYear != null
        ? (summary.firstYear === summary.lastYear ? String(summary.firstYear) : `${summary.firstYear} – ${summary.lastYear}`)
        : null;

    return (
        <>
            <div onClick={handleClose} className="bg-[rgba(0,0,0,0.35)]"
                style={{ position: 'fixed', inset: 0, zIndex: 49, opacity: visible ? 1 : 0, transition: 'opacity 0.25s' }} />
            <div
                ref={trapRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby="descendants-title"
                aria-describedby="descendants-eyebrow"
                className="flex flex-col w-[440px] max-w-[100vw] bg-column shadow-[-6px_0_28px_rgba(0,0,0,0.16)] outline-none"
                style={{
                    position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 50,
                    transform: visible ? 'translateX(0)' : 'translateX(100%)',
                    transition: 'transform 0.28s cubic-bezier(0.4,0,0.2,1)',
                }}
            >
                {/* Header: the small navy record hero the evidence sidebar uses (#448). */}
                <header className="dark-island flex items-start gap-2 pt-[18px] pb-[18px] pl-5 pr-3 shrink-0 bg-[color:var(--color-hero-bg)]">
                    <div className="min-w-0 flex-1 grid gap-[5px]">
                        <div id="descendants-eyebrow" className="eyebrow text-text-secondary break-words">{t('descendants_eyebrow', { name: personName })}</div>
                        <h2 id="descendants-title" className="serif text-xl leading-tight font-semibold text-text m-0">
                            {loading ? t('loading_descendants') : t('descendant_count_title', { count: summary?.count ?? 0 })}
                        </h2>
                        {!loading && summary && summary.count > 0 && (
                            <div className="text-sm text-text-secondary">
                                {t('descendants_generations', { count: summary.generations })}
                                {range && <> · <span className="date-mono">{range}</span></>}
                            </div>
                        )}
                    </div>
                    <button type="button" onClick={handleClose} aria-label={t('close_descendants')} title={t('close_descendants')}
                        className="grid place-items-center w-8 h-8 shrink-0 rounded-btn text-text-secondary hover:text-text hover:bg-surface-2 cursor-pointer focus-ring">
                        <X className="w-[18px] h-[18px]" aria-hidden="true" />
                    </button>
                </header>

                {children.length > 0 && (
                    <div className="flex items-center gap-2 px-4 pt-4 pb-1 shrink-0">
                        <div className="relative min-w-0 flex-1">
                            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-[11px] top-1/2 -translate-y-1/2 text-text-muted" />
                            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)}
                                placeholder={t('filter_by_name')} aria-label={t('filter_by_name')} autoComplete="off"
                                className={cx(fieldClass(), 'pl-[34px]')} />
                        </div>
                        {branchIds.length > 0 && !query && (
                            <button type="button" onClick={() => setOpen(allOpen ? new Set() : new Set(branchIds))}
                                className="shrink-0 rounded-btn border-0 bg-transparent px-2 py-1.5 text-sm text-link hover:underline cursor-pointer focus-ring">
                                {t(allOpen ? 'descendants_collapse_all' : 'descendants_expand_all')}
                            </button>
                        )}
                    </div>
                )}

                <ScrollArea className="flex-1 min-h-0 bg-column">
                    <div className="px-4 pt-3 pb-4">
                        {loading ? null : children.length === 0 ? (
                            <p className="m-0 py-6 text-center text-sm text-text-muted">{t('no_descendants')}</p>
                        ) : shown.length === 0 ? (
                            <p className="m-0 py-6 text-center text-sm text-text-muted">{t('descendants_no_match')}</p>
                        ) : (
                            <section aria-labelledby="descendants-children" className="grid gap-2.5">
                                <h3 id="descendants-children" className="eyebrow m-0">{t('descendants_children_heading', { count: children.length })}</h3>
                                <ul className="m-0 grid list-none gap-2.5 p-0">{children.map(renderCard)}</ul>
                            </section>
                        )}
                    </div>
                </ScrollArea>

                <div className="flex items-center gap-3 px-4 py-3 border-0 border-t border-solid border-border bg-card shrink-0">
                    <Link href={`/tree?rootId=${personId}`} className={cx(buttonClass({ variant: 'primary' }), 'no-underline gap-2')}>
                        <Network size={16} aria-hidden="true" />{t('open_as_tree_row')}
                    </Link>
                    <span className="text-meta text-text-muted">{t('click_to_open_page')}</span>
                </div>
            </div>
        </>
    );
}
