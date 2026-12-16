'use client';

import { useContext, useEffect, useSyncExternalStore } from 'react';
import { SessionContext } from 'next-auth/react';
import { DATA_MODE } from '@/lib/data';
import { useDesktopMode } from '@/app/hooks/useDesktopMode';

// Module-level cache shared by every menu (same idiom as useMyTrees): one
// /api/members/me per page load. A user change is a full page load here.
interface Me { isAdmin: boolean; requests: number }
let cache: Me | null = null;
let inFlight = false;
let listeners: Array<() => void> = [];

function subscribe(l: () => void) { listeners.push(l); return () => { listeners = listeners.filter(x => x !== l); }; }
function snapshot() { return cache; }
function serverSnapshot() { return null; }

function load(force = false) {
  if ((cache !== null && !force) || inFlight) return;
  inFlight = true;
  fetch('/api/members/me')
    .then(res => (res.ok ? res.json() : { isAdmin: false }))
    .then((data: { isAdmin?: boolean; requests?: number }) => {
      cache = { isAdmin: data.isAdmin === true, requests: typeof data.requests === 'number' ? data.requests : 0 };
    })
    .catch(() => { cache = { isAdmin: false, requests: 0 }; })
    .finally(() => {
      inFlight = false;
      for (const l of listeners) l();
    });
}

/**
 * True when the signed-in person is an active admin of this hosted instance (ADR
 * 0029), so the menus offer Members. Always false in the static and desktop builds,
 * which have no membership. Only hides the way in: every members route re-checks.
 */
export function useMembersAdmin(): boolean {
  return useMe()?.isAdmin === true;
}

/**
 * How many addresses members asked an admin to add (#494): the dot on the avatar and
 * the menu button, and the count on the Admin row. Zero for anyone but an admin.
 */
export function useMemberRequestCount(): number {
  const me = useMe();
  return me?.isAdmin ? me.requests : 0;
}

/** Fetch the count again, after the Admin page invites or declines. */
export function refreshMemberRequestCount(): void {
  load(true);
}

function useMe(): Me | null {
  // The context, not useSession: the phone menu button reads this on every screen, and
  // screens rendered without a SessionProvider (tests, the static shell) have none.
  const status = useContext(SessionContext)?.status;
  const isDesktop = useDesktopMode();
  const signedIn = status === 'authenticated' && DATA_MODE !== 'local' && !isDesktop;
  useEffect(() => { if (signedIn) load(); }, [signedIn]);
  const me = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return signedIn ? me : null;
}
