'use client';

import { Menu } from '@/lib/icons';
import { useMemberRequestCount } from '@/app/hooks/useMembersAdmin';

/**
 * The menu button's icon, with the red dot an admin's avatar carries while members
 * wait for an answer (#494): on a phone the drawer holds the Admin row, so the dot
 * goes on the button that opens it. The drawer row says how many.
 */
export function MenuIcon({ className }: { className?: string }) {
  const requests = useMemberRequestCount();
  return (
    <span className="relative inline-flex">
      <Menu className={className} aria-hidden="true" />
      {requests > 0 && <RequestDot className="-top-1.5 -right-1.5" />}
    </span>
  );
}

/** The dot itself: red with a white edge, so it reads on navy and on photos. */
export function RequestDot({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute w-3 h-3 rounded-full bg-[color:var(--color-error)] border-2 border-white ${className}`}
    />
  );
}
