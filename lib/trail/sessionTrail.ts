/**
 * The session trail (#26): the path taken through record pages in this tab, so a
 * research walk stays visible ("Mara Linden › Ivy Linden › Ivy & Tomas's family").
 *
 * It lives in `sessionStorage` (survives a reload, separate per tab, gone when the
 * tab closes) and holds only ids and the names already on screen. Nothing reaches
 * the server. When storage is unavailable it falls back to memory for the session.
 */

export type TrailType = 'person' | 'family' | 'place' | 'case';

export interface TrailStep {
  type: TrailType;
  /** The record's id, or for a place reached by name only, its name. */
  key: string;
  label: string;
  /** The record was deleted: the step shows as plain text, not a link. */
  gone?: boolean;
}

/** How the current page was reached. */
export type Arrival = 'link' | 'history' | 'other';

/** The most steps kept; older ones drop off the front. */
const MAX_STEPS = 30;

export const stepId = (s: Pick<TrailStep, 'type' | 'key'>) => `${s.type}:${s.key}`;

const ROUTES: Record<TrailType, string> = {
  person: '/people/view',
  family: '/families/view',
  place: '/places/view',
  case: '/cases/view',
};

/** The page a step links back to. A place known only by name goes by `?name=`. */
export function stepHref(s: Pick<TrailStep, 'type' | 'key'>): string {
  const byName = s.type === 'place' && !/^\d+$/.test(s.key);
  return `${ROUTES[s.type]}?${byName ? 'name' : 'id'}=${encodeURIComponent(s.key)}`;
}

/**
 * Arriving on `step`. The rules (#26):
 * - Back on the page the trail already ends on (a reload, a re-render): keep it.
 * - Followed a link from the page the trail ends on: grow it; a record already in
 *   the trail truncates it to that record instead (loops collapse).
 * - Browser Back or Forward onto a record in the trail: truncate to it.
 * - Anything else (a list, the nav, search, the tree, a pasted link): start again.
 * The record's label is refreshed from what the page loaded, and a revisited
 * record is no longer marked deleted.
 */
export function arrive(trail: TrailStep[], step: TrailStep, how: Arrival): TrailStep[] {
  const fresh: TrailStep = { type: step.type, key: step.key, label: step.label };
  const last = trail.at(-1);
  if (last && stepId(last) === stepId(step)) return [...trail.slice(0, -1), fresh];
  const at = trail.findIndex((s) => stepId(s) === stepId(step));
  if ((how === 'link' || how === 'history') && at >= 0) return [...trail.slice(0, at), fresh];
  if (how === 'link') return [...trail, fresh].slice(-MAX_STEPS);
  return [fresh];
}

/** A record was deleted: its steps stay, as plain text. */
export function markGone(trail: TrailStep[], type: TrailType, key: string): TrailStep[] {
  const id = stepId({ type, key });
  return trail.some((s) => stepId(s) === id) ? trail.map((s) => (stepId(s) === id ? { ...s, gone: true } : s)) : trail;
}

// ── storage ───────────────────────────────────────────────────────────────────

const TRAIL_KEY = 'heirloom.trail';
const PENDING_KEY = 'heirloom.trail.pending';
/** A followed link must land within this long to count as one. */
const PENDING_MS = 10_000;

let memory: { trail: TrailStep[]; pending: string | null } = { trail: [], pending: null };

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

const isStep = (v: unknown): v is TrailStep => {
  const s = v as TrailStep;
  return !!s && typeof s === 'object' && typeof s.key === 'string' && typeof s.label === 'string'
    && (s.type === 'person' || s.type === 'family' || s.type === 'place' || s.type === 'case');
};

export function readTrail(): TrailStep[] {
  const store = storage();
  if (!store) return memory.trail;
  try {
    const parsed: unknown = JSON.parse(store.getItem(TRAIL_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isStep).slice(-MAX_STEPS) : [];
  } catch {
    return memory.trail;
  }
}

export function writeTrail(trail: TrailStep[]): void {
  memory = { ...memory, trail };
  try {
    storage()?.setItem(TRAIL_KEY, JSON.stringify(trail));
  } catch {
    // Full or blocked: the in-memory copy carries the session.
  }
}

/** A trail link was followed from the page showing `fromId`. */
export function notePending(fromId: string, now = Date.now()): void {
  const value = JSON.stringify({ from: fromId, at: now });
  memory = { ...memory, pending: value };
  try {
    storage()?.setItem(PENDING_KEY, value);
  } catch {
    // Memory holds it.
  }
}

/** Reads and clears the followed link, returning the page it was followed from. */
export function takePending(now = Date.now()): string | null {
  let raw = memory.pending;
  const store = storage();
  try {
    if (store) { raw = store.getItem(PENDING_KEY) ?? raw; store.removeItem(PENDING_KEY); }
  } catch {
    // Use the memory copy.
  }
  memory = { ...memory, pending: null };
  if (!raw) return null;
  try {
    const { from, at } = JSON.parse(raw) as { from?: unknown; at?: unknown };
    return typeof from === 'string' && typeof at === 'number' && now - at >= 0 && now - at < PENDING_MS ? from : null;
  } catch {
    return null;
  }
}

/** Test seam: forget the in-memory fallback. */
export function resetTrailMemory(): void {
  memory = { trail: [], pending: null };
}
