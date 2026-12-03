'use client';

import { useCallback, useEffect, useRef } from 'react';

/** Where a person's menu opens, and how it was asked for. */
export interface PersonMenuRequest {
    personId: number;
    /** Viewport point: the pointer, or the card's foot for the keyboard. */
    x: number;
    y: number;
    via: 'pointer' | 'keyboard' | 'touch';
    /** The card (or the fan chart's segment), so the menu can give focus back to it. */
    card: HTMLElement | SVGElement;
}

/** A press this long opens the menu on touch (#257). */
export const LONG_PRESS_MS = 500;
/** A finger that moves further than this is dragging the tree, not pressing. */
const LONG_PRESS_SLOP = 10;

function cardFor(target: EventTarget | null): HTMLElement | SVGElement | null {
    if (!(target instanceof Element)) return null;
    const direct = target.closest<HTMLElement | SVGElement>('[data-person-id]');
    if (direct) return direct;
    // The context-menu key and Shift+F10 fire on the focused React Flow node, around the card.
    const node = target.closest('.react-flow__node');
    return node?.querySelector<HTMLElement>('[data-person-id]') ?? null;
}

/**
 * The tree canvas's ways into a person's menu (#257): a right-click (Shift +
 * right-click keeps the browser's own menu), the context-menu key or Shift+F10
 * on a focused card, and a 500 ms long press on touch, cancelled by a move of
 * more than 10 px so dragging the tree is unaffected. Spread the handlers on the
 * canvas wrapper (or the fan chart's SVG, whose person segments carry `data-person-id`).
 */
export function usePersonMenuGestures(onMenu: ((req: PersonMenuRequest) => void) | undefined) {
    const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; pointerId: number } | null>(null);
    // The click a long press ends in must not also select the card.
    const swallowClick = useRef(false);
    const lastPointer = useRef<string>('mouse');

    const cancel = useCallback(() => {
        if (press.current) clearTimeout(press.current.timer);
        press.current = null;
    }, []);
    useEffect(() => cancel, [cancel]);

    const onContextMenu = useCallback((e: React.MouseEvent) => {
        if (!onMenu || e.shiftKey) return;
        const card = cardFor(e.target);
        if (!card) return;
        e.preventDefault();
        // Touch browsers send their own contextmenu on a long press; ours runs on the timer.
        if (lastPointer.current === 'touch') return;
        const personId = Number(card.dataset.personId);
        if (!personId) return;
        const rect = card.getBoundingClientRect();
        // A key press has no pointer: it lands at 0,0 or outside the card.
        const keyboard = (e.clientX === 0 && e.clientY === 0) || e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
        onMenu(keyboard
            ? { personId, x: rect.left, y: rect.bottom + 4, via: 'keyboard', card }
            : { personId, x: e.clientX, y: e.clientY, via: 'pointer', card });
    }, [onMenu]);

    const onPointerDown = useCallback((e: React.PointerEvent) => {
        lastPointer.current = e.pointerType;
        if (!onMenu || e.pointerType !== 'touch') return;
        const card = cardFor(e.target);
        const personId = card ? Number(card.dataset.personId) : 0;
        if (!card || !personId) return;
        cancel();
        const { clientX: x, clientY: y, pointerId } = e;
        press.current = {
            x, y, pointerId,
            timer: setTimeout(() => {
                press.current = null;
                swallowClick.current = true;
                try { navigator.vibrate?.(10); } catch { /* no haptics here */ }
                onMenu({ personId, x, y, via: 'touch', card });
            }, LONG_PRESS_MS),
        };
    }, [onMenu, cancel]);

    const onPointerMove = useCallback((e: React.PointerEvent) => {
        const p = press.current;
        if (!p || e.pointerId !== p.pointerId) return;
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > LONG_PRESS_SLOP) cancel();
    }, [cancel]);

    const onClickCapture = useCallback((e: React.MouseEvent) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
        e.preventDefault();
    }, []);

    return { onContextMenu, onPointerDown, onPointerMove, onPointerUp: cancel, onPointerCancel: cancel, onClickCapture };
}
