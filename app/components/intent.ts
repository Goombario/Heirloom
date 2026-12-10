/**
 * Event handlers that warm a link's next page when the reader shows intent to open it.
 *
 * - Hover waits a moment before warming, so sweeping the pointer down a list does not
 *   start a prefetch for every row it crosses. Leaving before then cancels it.
 * - Focus and touch warm at once: both are deliberate, and a touch leaves only the
 *   short gap before its click.
 *
 * The warm functions (`prefetchPerson`, `prefetchFamily`, `prefetchPlaceDetail`) skip
 * records already cached or loading, so repeat calls cost nothing.
 */

/** How long the pointer rests on a link before its page is warmed. */
const HOVER_DELAY_MS = 80;

// The pointer is over one link at a time, so one pending hover is enough. Module
// level, so a re-render between enter and leave still cancels the right timer.
let pendingHover: ReturnType<typeof setTimeout> | null = null;

function cancelHover() {
    if (pendingHover != null) clearTimeout(pendingHover);
    pendingHover = null;
}

export interface IntentProps {
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onFocus: () => void;
    onTouchStart: () => void;
}

export function intentProps(warm: () => void): IntentProps {
    return {
        onMouseEnter: () => {
            cancelHover();
            pendingHover = setTimeout(() => { pendingHover = null; warm(); }, HOVER_DELAY_MS);
        },
        onMouseLeave: cancelHover,
        onFocus: warm,
        onTouchStart: warm,
    };
}

/**
 * Warm a page the reader is most likely to open next, once the browser is idle, with
 * no intent needed (the home page's pick-up person). Returns a cancel for an effect's
 * cleanup. Falls back to a short timeout where `requestIdleCallback` is missing (Safari).
 */
export function warmWhenIdle(warm: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(warm, { timeout: 2000 });
        return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 300);
    return () => window.clearTimeout(id);
}
