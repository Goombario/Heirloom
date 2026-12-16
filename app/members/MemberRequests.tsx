'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Card, CopperPill, MobileRow } from '@/app/components/ui';
import { Sheet } from '@/app/components/ui/Sheet';
import { Avatar } from '@/app/components/ui/Avatar';
import { ROLES } from '@/app/components/RolePicker';
import type { MemberRequest } from '@/lib/services/members';
import { useMemberText } from './memberText';

/*
 * Requests from members (#494). A member who shares a tree with an address that
 * can't sign in yet asks an admin to add them: the waiting share is the request.
 * Desktop shows them in a panel above the Members table, the phone as a section
 * above the member rows; Invite opens the normal invite with the request's context,
 * Decline removes the waiting share.
 */

type Ask = MemberRequest['asks'][number];

/** The words a request needs: who asked, what they share and how. */
export function useRequestText() {
  const t = useTranslations('members');
  const ts = useTranslations('shareTree');
  const text = useMemberText();
  const access = (ask: Ask) => ts(ROLES.find((r) => r.key === ask.permission)!.labelKey as Parameters<typeof ts>[0]);
  const asker = (ask: Ask) => ask.askedBy.name?.trim() || ask.askedBy.email || t('request_someone');
  const tree = (ask: Ask) => ask.treeName?.trim() || t('request_untitled_tree');
  /** Each person who asked, once, as a list: "Ellen Hale and Tom Ward". */
  const askers = (request: MemberRequest) => {
    const names = [...new Set(request.asks.map(asker))];
    return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(names);
  };
  return { access, asker, askers, tree, date: (ask: Ask) => text.date(ask.createdAt) ?? '' };
}

/** Desktop: the panel above the Members table. Nothing when no one is asking. */
export function RequestsPanel({ requests, busyEmail, onInvite, onDecline }: {
  requests: MemberRequest[];
  busyEmail: string | null;
  onInvite: (request: MemberRequest) => void;
  onDecline: (request: MemberRequest) => void;
}) {
  const t = useTranslations('members');
  const rt = useRequestText();
  if (requests.length === 0) return null;
  return (
    <Card pad={false} className="overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-border-light bg-card-alt px-3.5 py-2.5">
        <h2 className="m-0 eyebrow">{t('requests_title', { count: requests.length })}</h2>
        <span className="text-meta text-text-muted">{t('requests_hint')}</span>
      </div>
      <ul className="m-0 p-0 list-none">
        {requests.map((request, i) => (
          <li key={request.email} className={`flex items-start gap-3 px-3.5 py-3.5 ${i > 0 ? 'border-t border-border-light' : ''}`}>
            <Avatar name={request.email} size={40} className="shadow-sm" />
            <div className="min-w-0 flex-1">
              <div className="serif text-md font-semibold text-text break-all">{request.email}</div>
              {request.asks.map((ask) => (
                <div key={ask.pendingId} className="text-sm text-text-secondary">
                  {t.rich('request_line', {
                    name: rt.asker(ask),
                    tree: rt.tree(ask),
                    access: rt.access(ask),
                    b: (c) => <b className="font-medium text-text">{c}</b>,
                    i: (c) => <i>{c}</i>,
                  })}
                  {' · '}
                  <span className="date-mono">{rt.date(ask)}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="outline" disabled={busyEmail === request.email} onClick={() => onDecline(request)}
                aria-label={t('request_decline_label', { email: request.email })}>
                {t('request_decline')}
              </Button>
              <Button variant="primary" disabled={busyEmail === request.email} onClick={() => onInvite(request)}
                aria-label={t('request_invite_label', { email: request.email })}>
                {t('invite_short')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Phone: "1 request waiting" and a row per address, above the member rows. */
export function MobileRequestRows({ requests, onOpen }: {
  requests: MemberRequest[];
  onOpen: (request: MemberRequest) => void;
}) {
  const t = useTranslations('members');
  const rt = useRequestText();
  if (requests.length === 0) return null;
  return (
    <div className="md:hidden border-b border-border">
      <div className="px-4 pt-3 pb-1 text-meta text-text-muted font-mono">{t('requests_waiting', { count: requests.length })}</div>
      {requests.map((request, i) => {
        const first = request.asks[0];
        const sub = request.asks.length === 1
          ? t('request_row_sub', { name: rt.asker(first), tree: rt.tree(first), access: rt.access(first) })
          : t('request_row_sub_many', { names: rt.askers(request), count: request.asks.length });
        return (
          <MobileRow
            key={request.email}
            divided={i > 0}
            onClick={() => onOpen(request)}
            className="min-h-16"
            end="chevron"
            lead={<Avatar name={request.email} size={40} className="shadow-sm" />}
            label={<span className="block truncate serif text-md font-semibold">{request.email}</span>}
            sub={<span className="block truncate">{sub}</span>}
          />
        );
      })}
    </div>
  );
}

/** Phone: one request. Invite as member, then the sign-in link as with any invite; or Decline. */
export function RequestSheet({ request, onClose, onInvite, onDecline }: {
  request: MemberRequest | null;
  onClose: () => void;
  onInvite: (request: MemberRequest) => Promise<void>;
  onDecline: (request: MemberRequest) => void;
}) {
  const t = useTranslations('members');
  const rt = useRequestText();
  const [busy, setBusy] = useState(false);
  if (!request) return null;
  const first = request.asks[0];
  return (
    <Sheet open onClose={onClose} title={t('request_sheet_title')}>
      <div className="-mx-4 -mt-3">
        <div className="px-4 py-3 border-b border-border">
          <div className="text-base text-text break-all">{request.email}</div>
          <div className="text-meta text-text-muted">{t('request_asked_on', { names: rt.askers(request), date: rt.date(first) })}</div>
        </div>
        <div className="px-4 py-3 border-b border-border">
          <div className="eyebrow pb-1">{t('request_shared_with_them')}</div>
          {request.asks.map((ask) => (
            <div key={ask.pendingId} className="text-base text-text">
              <i>{rt.tree(ask)}</i> <span className="text-text-secondary">· {rt.access(ask)}</span>
            </div>
          ))}
        </div>
        <div className="px-4 pt-4 grid gap-2 justify-items-center pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]">
          <CopperPill className="w-full" disabled={busy} onClick={async () => {
            setBusy(true);
            try { await onInvite(request); } finally { setBusy(false); }
          }}>
            {t('request_invite_member')}
          </CopperPill>
          <p className="m-0 text-meta text-text-muted text-center">{t('request_then_copy')}</p>
          <button type="button" disabled={busy} onClick={() => onDecline(request)}
            className="min-h-11 px-4 text-base font-semibold text-error cursor-pointer rounded-lg focus-ring disabled:opacity-50">
            {t('request_decline')}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** The Invite dialog's note when it comes from a request: who asked, and what they'll see. */
export function RequestInviteNote({ request }: { request: MemberRequest }) {
  const t = useTranslations('members');
  const rt = useRequestText();
  const name = request.email.split('@')[0];
  const first = request.asks[0];
  return (
    <p className="m-0">
      {request.asks.length === 1
        ? t.rich('request_invite_note', {
          asker: rt.asker(first), name, tree: rt.tree(first), access: rt.access(first),
          b: (c) => <b>{c}</b>, i: (c) => <i>{c}</i>,
        })
        : t.rich('request_invite_note_many', {
          asker: rt.askers(request), name, count: request.asks.length,
          b: (c) => <b>{c}</b>,
        })}
    </p>
  );
}
