'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import ConfirmDialog from '@/app/components/ConfirmDialog';
import { ConfirmSheet } from '@/app/components/ui/Sheet';
import { afterSheetStep } from '@/app/families/new/mobile/NewFamilySheet';
import { refreshMemberRequestCount } from '@/app/hooks/useMembersAdmin';
import type { MemberRequest } from '@/lib/services/members';
import {
  Badge, Button, CopperPill, CoverBand, DataTable, EmptyState, ChoiceFilter, InlineDataError, ListToolbar, MobileListHeader, PageShell,
  SegmentedControl, TablePanel, showErrorToast, showSuccessToast, type Column,
} from '@/app/components/ui';
import { useTree } from '@/app/contexts/TreeContext';
import { useDocumentTitle } from '@/app/hooks/useDocumentTitle';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { Plus, Shield } from '@/lib/icons';
import { formatMediaBytes } from '@/lib/media/format-bytes';
import type { MediaLimitMode, MemberListRow, MemberRole, MemberStatus } from '@/lib/db/queries/members';
import { AdminLog } from './AdminLog';
import { copySignInLink } from './CopySignInLink';
import { InviteMemberDialog } from './InviteMemberDialog';
import { MobileRequestRows, RequestSheet, RequestsPanel, useRequestText } from './MemberRequests';
import { MemberRowMenu, type MemberActions } from './MemberRowMenu';
import { memberName, useMemberText } from './memberText';
import {
  filterMembers, InviteMemberSheet, MemberAvatar, MemberSheet, MobileMemberRows, MobileMembersFilters, type PhoneView,
} from './MobileMembers';
import { OrphanMediaNotice } from './OrphanMediaNotice';
import { DefaultLimitDialog, MediaLimitDialog, MediaLimitSheet } from './LimitDialogs';
import { MobileStorage, StorageTab, limitModeOf } from './StorageTab';
import {
  declineMemberRequest, saveDefaultLimit, useMemberLog, useMemberRequests, useMembers, useOrphanMediaCheck, useStorageOverview,
} from './useMembers';

type Tab = 'storage' | 'members' | 'log';
type StatusFilter = 'all' | MemberStatus;

const STATUS_TONE: Record<MemberStatus, 'green' | 'warning' | 'outline'> = {
  active: 'green',
  invited: 'warning',
  revoked: 'outline',
};

/**
 * Admin (#656, ADR 0029; Storage from #288 and #292): who can sign in to this hosted
 * site and how much media space each person uses, admin only. Desktop has three tabs,
 * Storage (first), Members and Admin log; the phone has the same three as a switch
 * above the list kit. `?invite=` opens Invite with the address filled in (Share
 * tree's "Invite them too").
 */
export default function MembersPageClient() {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  useDocumentTitle(t('title'));
  const router = useRouter();
  const params = useSearchParams();
  const isMobile = useIsMobile();
  const { currentUserId } = useTree();
  const api = useMembers();
  const text = useMemberText();

  const locale = useLocale();
  const prefill = params.get('invite') ?? '';
  // Storage is the first tab (#288); "Invite them too" lands on Members.
  const [tab, setTab] = useState<Tab>(() => (prefill ? 'members' : 'storage'));
  const [status, setStatus] = useState<StatusFilter>('all');
  const [phoneView, setPhoneView] = useState<PhoneView>('all');
  const [query, setQuery] = useState('');
  const [inviting, setInviting] = useState(prefill !== '');
  // "Invite them too" can arrive while this page is already open.
  useEffect(() => { if (prefill) setInviting(true); }, [prefill]);
  const [revoking, setRevoking] = useState<MemberListRow | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [openEmail, setOpenEmail] = useState<string | null>(null);
  const [logVersion, setLogVersion] = useState(0);
  const tabRefs = useRef(new Map<Tab, HTMLButtonElement>());

  const showLog = tab === 'log';
  const log = useMemberLog(showLog, logVersion);
  const orphans = useOrphanMediaCheck(showLog);
  const storage = useStorageOverview(tab === 'storage', logVersion);
  const [limitFor, setLimitFor] = useState<MemberListRow | null>(null);
  const [changingDefault, setChangingDefault] = useState(false);
  // Requests from members (#494): fetched again with every change, as an invite ends one.
  const requests = useMemberRequests(logVersion);
  const rt = useRequestText();
  const [requestFor, setRequestFor] = useState<MemberRequest | null>(null);
  const [openRequest, setOpenRequest] = useState<MemberRequest | null>(null);
  const [declining, setDeclining] = useState<MemberRequest | null>(null);
  const [declineBusy, setDeclineBusy] = useState(false);

  const members = api.members;
  const activeAdmins = members.filter((m) => m.Role === 'admin' && m.Status === 'active').length;
  const isLastAdmin = (m: MemberListRow) => m.Role === 'admin' && m.Status === 'active' && activeAdmins <= 1;
  const counts = useMemo(() => ({
    active: members.filter((m) => m.Status === 'active').length,
    invited: members.filter((m) => m.Status === 'invited').length,
    revoked: members.filter((m) => m.Status === 'revoked').length,
  }), [members]);
  const [deskQuery, setDeskQuery] = useState('');
  const shown = useMemo(() => filterMembers(members, status, deskQuery), [members, status, deskQuery]);
  const phoneRows = useMemo(() => filterMembers(members, phoneView, query), [members, phoneView, query]);
  const openMember = members.find((m) => m.Id === openId || (openEmail !== null && m.Email === openEmail)) ?? null;

  const closeInvite = () => {
    setInviting(false);
    setRequestFor(null);
    if (prefill) router.replace('/members');
  };
  const changed = () => {
    setLogVersion((v) => v + 1);
    refreshMemberRequestCount();
  };

  /** Decline: the waiting shares for that address go; the member sees it gone from Share. */
  const decline = async () => {
    if (!declining) return;
    setDeclineBusy(true);
    try {
      await declineMemberRequest(declining.email);
      changed();
      setOpenRequest(null);
      showSuccessToast(t('done_declined', { email: declining.email }));
      setDeclining(null);
    } catch (err) {
      showErrorToast(text.failure(err));
      // Gone already (an admin invited or declined it elsewhere): show the list as it is now.
      changed();
      setDeclining(null);
    } finally {
      setDeclineBusy(false);
    }
  };
  /** Phone: Invite as member at once, then that person's sheet with Copy sign-in link. */
  const inviteFromSheet = async (request: MemberRequest) => {
    try {
      await api.invite(request.email, 'member');
      changed();
      setOpenRequest(null);
      showSuccessToast(t('done_invited', { email: request.email }));
      afterSheetStep(() => { setOpenId(null); setOpenEmail(request.email); });
    } catch (err) {
      showErrorToast(text.failure(err));
    }
  };
  const declineBody = (request: MemberRequest) => {
    const first = request.asks[0];
    return request.asks.length === 1
      ? t.rich('decline_body', { asker: rt.asker(first), email: request.email, tree: rt.tree(first), b: (c) => <b className="text-text">{c}</b>, i: (c) => <i>{c}</i> })
      : t.rich('decline_body_many', { asker: rt.askers(request), email: request.email, count: request.asks.length, b: (c) => <b className="text-text">{c}</b> });
  };

  const actions: MemberActions = {
    onRole: async (m, role: MemberRole) => {
      try {
        await api.setRole(m.Id, role);
        changed();
        showSuccessToast(role === 'admin' ? t('done_role_admin', { name: memberName(m) }) : t('done_role_member', { name: memberName(m) }));
      } catch (err) {
        showErrorToast(text.failure(err));
      }
    },
    onRevoke: (m) => setRevoking(m),
    onRestore: async (m) => {
      try {
        await api.restore(m.Id);
        changed();
        showSuccessToast(t('done_restored', { name: memberName(m) }));
      } catch (err) {
        showErrorToast(text.failure(err));
      }
    },
    onCopyLink: () => void copySignInLink({ copied: t('copied'), failed: t('copy_failed') }),
    onCancelInvite: async (m) => {
      try {
        await api.cancelInvite(m.Id);
        changed();
        showSuccessToast(t('done_cancelled', { email: m.Email }));
      } catch (err) {
        showErrorToast(text.failure(err));
      }
    },
  };

  const defaultBytes = storage.overview?.defaultLimitBytes ?? null;
  /** Change storage limit: saved, logged, and the row refreshed. A refusal stays open with a toast. */
  const saveLimit = async (m: MemberListRow, mode: MediaLimitMode, bytes?: number) => {
    try {
      await api.setMediaLimit(m.Id, mode, bytes);
      changed();
      setLimitFor(null);
      const name = memberName(m);
      showSuccessToast(mode === 'none'
        ? t('done_limit_none', { name })
        : mode === 'default'
          ? t('done_limit_default', { name })
          : t('done_limit_own', { name, size: formatMediaBytes(bytes ?? 0, locale) }));
    } catch (err) {
      showErrorToast(text.failure(err));
    }
  };
  const saveDefault = async (bytes: number) => {
    try {
      await saveDefaultLimit(bytes);
      changed();
      setChangingDefault(false);
      showSuccessToast(t('done_default', { size: formatMediaBytes(bytes, locale) }));
    } catch (err) {
      showErrorToast(text.failure(err));
    }
  };

  const columns: Column<MemberListRow>[] = [
    {
      key: 'person',
      header: t('col_person'),
      render: (m) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <MemberAvatar member={m} size={32} />
          <div className="min-w-0">
            {m.Status === 'invited' ? (
              <>
                <div className="text-sm text-text truncate">{m.Email}</div>
                <div className="text-meta text-text-muted">{t('not_signed_in')}</div>
              </>
            ) : (
              <>
                <div className="serif text-base font-semibold text-text truncate">
                  {memberName(m)}
                  {m.UserId === currentUserId && <span className="ml-1.5 font-sans text-meta font-normal text-text-muted">{t('you')}</span>}
                </div>
                <div className="text-meta text-text-muted truncate">{m.Email}</div>
              </>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('col_role'),
      render: (m) => m.Role === 'admin'
        ? <Badge tone="neutral"><Shield className="w-3 h-3" aria-hidden="true" />{t('role_admin')}</Badge>
        : <span className="text-sm text-text-secondary">{t('role_member')}</span>,
    },
    {
      key: 'status',
      header: t('col_status'),
      render: (m) => <Badge tone={STATUS_TONE[m.Status]}>{t(`status_${m.Status}`)}</Badge>,
    },
    {
      key: 'trees',
      header: t('col_trees'),
      render: (m) => {
        const trees = text.trees(m);
        return trees ? <span className="text-sm">{trees}</span> : <span className="text-sm text-text-muted">{t('trees_none')}</span>;
      },
    },
    {
      key: 'storage',
      header: t('col_storage'),
      render: (m) => {
        const used = text.storage(m);
        return used ? <span className="text-sm tabular-nums">{used}</span> : <span className="text-sm text-text-muted" aria-label={t('storage_none')}>—</span>;
      },
    },
    {
      key: 'last',
      header: t('col_last_sign_in'),
      render: (m) => {
        const day = text.date(m.LastSignInAt);
        return day ? <span className="date-mono text-meta">{day}</span> : <span className="text-sm text-text-muted">{t('never')}</span>;
      },
    },
    {
      key: 'added',
      header: t('col_added'),
      render: (m) => <span className="text-sm text-text-muted">{text.added(m)}</span>,
    },
    {
      key: 'menu',
      header: <span className="sr-only">{t('col_actions')}</span>,
      align: 'right',
      width: 48,
      render: (m) => <MemberRowMenu member={m} lastAdmin={isLastAdmin(m)} actions={actions} />,
    },
  ];

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'storage', label: t('tab_storage') },
    { id: 'members', label: t('tab_members'), count: members.length },
    { id: 'log', label: t('tab_log') },
  ];
  const onTabKey = (e: React.KeyboardEvent, id: Tab) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const ids = tabs.map((x) => x.id);
    const at = ids.indexOf(id);
    const next = e.key === 'Home' ? ids[0]
      : e.key === 'End' ? ids[ids.length - 1]
        : ids[(at + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
    setTab(next);
    tabRefs.current.get(next)?.focus();
  };

  const shell = {
    topBar: <MobileListHeader title={t('title')} />,
    contentClassName: 'max-md:p-0!',
  };
  // Desktop (#59): the short navy band, as on the other list pages.
  const band = (
    <div className="hidden md:block mb-4">
      <CoverBand
        variant="short"
        eyebrow={t('eyebrow')}
        title={t('title')}
        meta={api.load === 'ready' ? (
          <>
            <span className="tabular-nums">{t('count', { count: members.length })}</span>
            {requests.length > 0 && <> · <span className="tabular-nums">{t('requests_waiting', { count: requests.length })}</span></>}
            {' · '}{t('subtitle')}
          </>
        ) : t('subtitle')}
      />
    </div>
  );

  if (api.load !== 'ready') {
    return (
      <PageShell {...shell} busy={api.load === 'loading'}>
        {band}
        <div className="max-md:p-4">
          {api.load === 'forbidden' && <EmptyState variant="empty" title={t('forbidden_title')} message={t('forbidden_body')} />}
          {api.load === 'error' && <InlineDataError message={t('load_failed')} retryLabel={tc('retry')} onRetry={() => void api.refresh()} />}
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell {...shell}>
      {band}
      {/* Phone: Storage | Members | Log (#288) */}
      <div className="md:hidden px-4 pt-3 pb-1">
        <SegmentedControl
          fullWidth
          aria-label={t('tabs_label')}
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          options={[
            { v: 'storage', l: t('tab_storage') },
            { v: 'members', l: t('tab_members') },
            { v: 'log', l: t('tab_log_short') },
          ]}
        />
      </div>
      {tab === 'storage' && (
        <MobileStorage
          members={members}
          overview={storage.overview}
          failed={storage.failed}
          onRetry={changed}
          onOpen={setLimitFor}
          onChangeDefault={() => setChangingDefault(true)}
        />
      )}
      {tab === 'members' && (
        <>
          <MobileMembersFilters query={query} onQuery={setQuery} view={phoneView} onView={setPhoneView} />
          <MobileRequestRows requests={requests} onOpen={setOpenRequest} />
          <MobileMemberRows rows={phoneRows} meId={currentUserId} onOpen={(m) => { setOpenEmail(null); setOpenId(m.Id); }} />
        </>
      )}
      {tab === 'log' && (
        <div className="md:hidden pt-2">
          <OrphanMediaNotice check={orphans.check} failed={orphans.failed} />
          <AdminLog entries={log.entries} failed={log.failed} onRetry={changed} />
        </div>
      )}
      <div className="h-24 md:hidden" aria-hidden="true" />
      {tab === 'members' && <CopperPill floating icon={<Plus aria-hidden="true" />} onClick={() => setInviting(true)}>{t('invite_short')}</CopperPill>}
      <MemberSheet
        member={isMobile ? openMember : null}
        lastAdmin={openMember ? isLastAdmin(openMember) : false}
        api={{ ...api, setRole: async (id, role) => { const r = await api.setRole(id, role); changed(); return r; } }}
        onClose={() => { setOpenId(null); setOpenEmail(null); }}
      />
      <RequestSheet
        request={isMobile ? openRequest : null}
        onClose={() => setOpenRequest(null)}
        onInvite={inviteFromSheet}
        onDecline={setDeclining}
      />
      <ConfirmSheet
        open={isMobile && declining !== null}
        title={t('decline_title')}
        body={declining ? declineBody(declining) : ''}
        confirmLabel={t('request_decline')}
        keepLabel={tc('cancel')}
        busy={declineBusy}
        onClose={() => setDeclining(null)}
        onConfirm={() => void decline()}
      />
      <InviteMemberSheet
        open={isMobile && inviting}
        initialEmail={prefill}
        api={api}
        onClose={closeInvite}
        onInvited={(email) => { changed(); setOpenEmail(email); }}
      />

      {/* Desktop */}
      <div className="hidden md:block">
        <div role="tablist" aria-label={t('tabs_label')} className="flex gap-0.5 border-b border-border mb-4">
          {tabs.map(({ id, label, count }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                ref={(node) => { if (node) tabRefs.current.set(id, node); else tabRefs.current.delete(id); }}
                type="button"
                role="tab"
                id={`members-tab-${id}`}
                aria-controls={`members-panel-${id}`}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={(e) => onTabKey(e, id)}
                className={`min-h-11 px-3.5 -mb-px text-sm inline-flex items-center gap-1 cursor-pointer focus-ring-inset border-b-2 ${active ? 'border-primary text-text font-semibold' : 'border-transparent text-text-secondary'}`}
              >
                {label}
                {count !== undefined && <span className="font-mono text-xs text-text-muted font-normal"><span className="sr-only">, </span>{count}</span>}
              </button>
            );
          })}
        </div>

        {tab === 'storage' ? (
          <div role="tabpanel" id="members-panel-storage" aria-labelledby="members-tab-storage">
            <StorageTab
              members={members}
              overview={storage.overview}
              failed={storage.failed}
              meId={currentUserId}
              onRetry={changed}
              onChangeLimit={setLimitFor}
              onChangeDefault={() => setChangingDefault(true)}
            />
          </div>
        ) : tab === 'members' ? (
          <div role="tabpanel" id="members-panel-members" aria-labelledby="members-tab-members" className="grid gap-4">
            <ListToolbar
              search={deskQuery}
              onSearchChange={setDeskQuery}
              searchLabel={t('filter_placeholder')}
              action={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => setInviting(true)}>{t('invite')}</Button>}
              filters={<ChoiceFilter<StatusFilter> label={t('col_status')} value={status} all="all" onChange={setStatus} options={[
                { value: 'all', label: t('filter_all'), count: members.length },
                { value: 'active', label: t('status_active'), count: counts.active },
                { value: 'invited', label: t('status_invited'), count: counts.invited },
                { value: 'revoked', label: t('status_revoked'), count: counts.revoked },
              ]} />}
            />
            <RequestsPanel
              requests={requests}
              busyEmail={declineBusy ? declining?.email ?? null : null}
              onInvite={setRequestFor}
              onDecline={setDeclining}
            />
            <TablePanel page={1} pageSize={Math.max(1, shown.length)} total={shown.length} onPage={() => {}}>
              <DataTable
                columns={columns}
                rows={shown}
                rowKey={(m) => m.Id}
                rowClassName={(m) => (m.Status === 'revoked' ? 'opacity-70' : undefined)}
                empty={<p className="m-0 px-4 py-8 text-center text-sm text-text-muted">{t('empty_filtered')}</p>}
              />
            </TablePanel>
          </div>
        ) : (
          <div role="tabpanel" id="members-panel-log" aria-labelledby="members-tab-log">
            <OrphanMediaNotice check={orphans.check} failed={orphans.failed} />
            <AdminLog entries={log.entries} failed={log.failed} onRetry={changed} />
          </div>
        )}
      </div>

      {limitFor && defaultBytes !== null && (isMobile ? (
        <MediaLimitSheet member={limitFor} defaultBytes={defaultBytes} onClose={() => setLimitFor(null)} onSave={(mode, bytes) => saveLimit(limitFor, mode, bytes)} />
      ) : (
        <MediaLimitDialog member={limitFor} defaultBytes={defaultBytes} onClose={() => setLimitFor(null)} onSave={(mode, bytes) => saveLimit(limitFor, mode, bytes)} />
      ))}
      {changingDefault && defaultBytes !== null && (
        <DefaultLimitDialog
          defaultBytes={defaultBytes}
          onDefault={members.filter((m) => m.Status !== 'revoked' && limitModeOf(m) === 'default').length}
          isPhone={isMobile}
          onClose={() => setChangingDefault(false)}
          onSave={saveDefault}
        />
      )}
      <InviteMemberDialog
        open={!isMobile && (inviting || requestFor !== null)}
        initialEmail={prefill}
        request={requestFor}
        onClose={closeInvite}
        onInvite={async (email, role) => { await api.invite(email, role); changed(); }}
      />
      <ConfirmDialog
        open={!isMobile && declining !== null}
        variant="calm"
        tone="danger"
        title={t('decline_title')}
        body={declining ? declineBody(declining) : ''}
        confirmLabel={t('request_decline')}
        cancelLabel={tc('cancel')}
        busy={declineBusy}
        onCancel={() => setDeclining(null)}
        onConfirm={() => void decline()}
      />
      <ConfirmDialog
        open={revoking !== null}
        variant="calm"
        tone="danger"
        title={revoking ? t('revoke_title', { name: memberName(revoking) }) : ''}
        body={revoking ? t('revoke_body', { name: memberName(revoking) }) : ''}
        bullets={revoking ? [t('revoke_bullet_kept', { name: memberName(revoking) }), t('revoke_bullet_shares', { name: memberName(revoking) })] : []}
        confirmLabel={t('revoke_row')}
        cancelLabel={t('keep')}
        busy={revokeBusy}
        onCancel={() => setRevoking(null)}
        onConfirm={async () => {
          if (!revoking) return;
          setRevokeBusy(true);
          try {
            await api.revoke(revoking.Id);
            changed();
            showSuccessToast(t('done_revoked', { name: memberName(revoking) }));
            setRevoking(null);
          } catch (err) {
            showErrorToast(text.failure(err));
          } finally {
            setRevokeBusy(false);
          }
        }}
      />
    </PageShell>
  );
}
