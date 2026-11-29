'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Badge, Card, DataTable, FilterChip, InlineDataError, ListToolbar, MobileRow, TablePanel, cx, type Column } from '@/app/components/ui';
import { useMenuKeyboard } from '@/app/components/ui/useMenuKeyboard';
import { Ellipsis, HardDrive } from '@/lib/icons';
import { formatMediaBytes } from '@/lib/media/format-bytes';
import { foldForSearch } from '@/lib/utils/search-fold';
import type { MediaLimitMode, MemberListRow } from '@/lib/db/queries/members';
import type { StorageOverview } from '@/lib/services/members';
import { memberName } from './memberText';
import { MemberAvatar } from './MobileMembers';

/*
 * The Admin page's Storage tab (#288, per-person limits from #292): three tiles, the
 * default line with Change default, then one row per person with their total over
 * the trees they own against their limit. No tree names anywhere: admins see a
 * total and a count per person, which is what the privacy page already says.
 */

/** At or over this share of their limit, a person is "near their limit". */
const NEAR_LIMIT_PERCENT = 80;

export interface StorageRow {
  member: MemberListRow;
  used: number;
  /** Null: no limit. */
  limit: number | null;
  mode: MediaLimitMode;
  /** Null when there's no limit. */
  percent: number | null;
}

export function limitModeOf(m: MemberListRow): MediaLimitMode {
  if (m.MediaUnlimited) return 'none';
  return m.MediaLimitBytes != null ? 'own' : 'default';
}

/** One row per person, most space used first. */
function storageRows(members: MemberListRow[], defaultBytes: number): StorageRow[] {
  return members
    .map((member) => {
      const mode = limitModeOf(member);
      const limit = mode === 'none' ? null : mode === 'own' ? Number(member.MediaLimitBytes) : defaultBytes;
      const used = member.StorageBytes ?? 0;
      return { member, used, limit, mode, percent: limit === null ? null : (used / limit) * 100 };
    })
    .sort((a, b) => b.used - a.used || memberName(a.member).localeCompare(memberName(b.member)));
}

const isNear = (r: StorageRow) => r.percent !== null && r.percent >= NEAR_LIMIT_PERCENT;

type Filter = 'all' | 'near' | 'own';

/** The use-of-limit bar and its percent. Copper-edge once near the limit. */
function LimitMeter({ row, className }: { row: StorageRow; className?: string }) {
  const t = useTranslations('members');
  if (row.percent === null) return null;
  const pct = Math.round(row.percent);
  const near = isNear(row);
  return (
    <span className={cx('flex items-center gap-2 min-w-0', className)}>
      <span
        role="progressbar"
        aria-label={t('storage_use_label', { name: memberName(row.member) })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, pct)}
        className="flex-1 min-w-[60px] h-1.5 rounded-full bg-surface-2 overflow-hidden"
      >
        <span className={cx('block h-full rounded-full', near ? 'bg-warning-edge' : 'bg-segment-on')} style={{ width: `${Math.min(100, row.percent)}%` }} />
      </span>
      <span className={cx('w-10 text-right font-mono text-xs tabular-nums', near ? 'text-warning-text' : 'text-text-muted')}>{pct}%</span>
    </span>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: React.ReactNode }) {
  return (
    <Card pad={false} className="px-4 py-3">
      <div className="eyebrow">{label}</div>
      <div className="serif text-xl font-semibold text-text tabular-nums mt-1">{value}</div>
      <div className="text-meta text-text-muted">{sub}</div>
    </Card>
  );
}

/** The three tiles: media on this server, free on the media disk, people near their limit. */
function StorageTiles({ overview, rows }: { overview: StorageOverview; rows: StorageRow[] }) {
  const t = useTranslations('members');
  const locale = useLocale();
  const near = rows.filter(isNear);
  return (
    <div className="grid grid-cols-3 gap-3">
      <Tile
        label={t('storage_tile_server')}
        value={formatMediaBytes(overview.totalBytes, locale)}
        sub={t('storage_tile_server_sub', { members: rows.length, trees: overview.treeCount })}
      />
      <Tile
        label={t('storage_tile_disk')}
        value={overview.disk ? formatMediaBytes(overview.disk.freeBytes, locale) : '—'}
        sub={overview.disk ? t('storage_tile_disk_of', { total: formatMediaBytes(overview.disk.totalBytes, locale) }) : t('storage_tile_disk_unknown')}
      />
      <Tile
        label={t('storage_tile_near')}
        value={t('storage_people', { count: near.length })}
        sub={near.length === 0
          ? t('storage_tile_near_none', { percent: NEAR_LIMIT_PERCENT })
          : near.length === 1
            ? t('storage_tile_near_one', { name: memberName(near[0].member), percent: Math.round(near[0].percent ?? 0) })
            : t('storage_tile_near_many', { percent: NEAR_LIMIT_PERCENT })}
      />
    </div>
  );
}

/** "Each person can hold 500 MB … Change default". */
function DefaultLine({ defaultBytes, onChangeDefault, className }: { defaultBytes: number; onChangeDefault: () => void; className?: string }) {
  const t = useTranslations('members');
  const locale = useLocale();
  return (
    <p className={cx('m-0 text-sm text-text-secondary', className)}>
      {t.rich('storage_default_line', { size: formatMediaBytes(defaultBytes, locale), b: (c) => <b className="font-semibold text-text">{c}</b> })}
      {' '}
      <button type="button" onClick={onChangeDefault} className="text-link underline underline-offset-2 cursor-pointer focus-ring rounded-sm">
        {t('storage_change_default')}
      </button>
    </p>
  );
}

/** The ⋯ on a person's row: one item, Change storage limit…. */
function StorageRowMenu({ member, onChangeLimit }: { member: MemberListRow; onChangeLimit: () => void }) {
  const t = useTranslations('members');
  const [open, setOpen] = useState(false);
  // The table panel clips what overflows it, so the last rows open their menu upward.
  const [up, setUp] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (returnFocus: boolean) => { setOpen(false); if (returnFocus) trigger.current?.focus(); };
  const onKeyDown = useMenuKeyboard({ open, menuRef: menu, onClose: close });
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);
  const label = t('actions_for', { name: memberName(member) });
  return (
    <div ref={wrap} className="relative inline-block">
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          const panel = trigger.current?.closest('.table-panel')?.getBoundingClientRect();
          const at = trigger.current?.getBoundingClientRect();
          setUp(!!panel && !!at && panel.bottom - at.bottom < 56);
          setOpen((o) => !o);
        }}
        className={cx(
          'grid place-items-center w-8 h-8 rounded-full border text-text-muted cursor-pointer focus-ring',
          open ? 'border-border bg-surface-2 text-text' : 'border-transparent hover:bg-surface-2',
        )}
      >
        <Ellipsis className="w-4 h-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          className={cx('absolute right-0 z-40 w-60', up ? 'bottom-full mb-1' : 'top-full mt-1', 'rounded-lg border border-border bg-card p-1.5 shadow-[var(--shadow-lg)] text-left')}
        >
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => { setOpen(false); onChangeLimit(); }}
            className="flex w-full min-h-9 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm text-text cursor-pointer hover:bg-hover-surface focus-ring-inset"
          >
            <HardDrive className="w-4 h-4" aria-hidden="true" />
            <span>{t('storage_change_limit')}</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Desktop Storage tab. */
export function StorageTab({ members, overview, failed, meId, onRetry, onChangeLimit, onChangeDefault }: {
  members: MemberListRow[];
  overview: StorageOverview | null;
  failed: boolean;
  meId: number | null;
  onRetry: () => void;
  onChangeLimit: (m: MemberListRow) => void;
  onChangeDefault: () => void;
}) {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const rows = useMemo(() => (overview ? storageRows(members, overview.defaultLimitBytes) : []), [members, overview]);

  if (failed && !overview) return <InlineDataError message={t('storage_failed')} retryLabel={tc('retry')} onRetry={onRetry} />;
  if (!overview) return null;

  const q = foldForSearch(query.trim());
  const shown = rows
    .filter((r) => filter === 'all' || (filter === 'near' ? isNear(r) : r.mode !== 'default'))
    .filter((r) => !q || foldForSearch(`${r.member.Name ?? ''} ${r.member.Email}`).includes(q));

  const columns: Column<StorageRow>[] = [
    {
      key: 'member',
      header: t('storage_col_member'),
      render: ({ member: m }) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <MemberAvatar member={m} size={30} />
          <div className="min-w-0">
            <div className="serif text-base font-semibold text-text truncate">
              {memberName(m)}
              {m.UserId !== null && m.UserId === meId && <span className="ml-1.5 font-sans text-meta font-normal text-text-muted">{t('you')}</span>}
            </div>
            {m.Name && <div className="text-meta text-text-muted truncate">{m.Email}</div>}
          </div>
        </div>
      ),
    },
    {
      key: 'trees',
      header: t('storage_col_trees'),
      width: 72,
      render: ({ member: m }) => <span className="font-mono text-xs tabular-nums">{m.TreesOwned}</span>,
    },
    {
      key: 'used',
      header: t('storage_col_used'),
      width: 110,
      render: (r) => r.member.TreesOwned > 0
        ? <span className="font-mono text-xs tabular-nums">{formatMediaBytes(r.used, locale)}</span>
        : <span className="text-text-muted" aria-label={t('storage_none')}>—</span>,
    },
    {
      key: 'limit',
      header: t('storage_col_limit'),
      width: 170,
      render: (r) => (
        <span className="text-sm whitespace-nowrap">
          {r.limit === null ? t('storage_no_limit') : formatMediaBytes(r.limit, locale)}
          {r.mode === 'own' && <Badge tone="outline" shape="pill" className="ml-1.5">{t('storage_own_limit')}</Badge>}
        </span>
      ),
    },
    {
      key: 'use',
      header: t('storage_col_use'),
      render: (r) => (r.member.TreesOwned > 0 ? <LimitMeter row={r} /> : null),
    },
    {
      key: 'menu',
      header: <span className="sr-only">{t('col_actions')}</span>,
      align: 'right',
      width: 48,
      render: (r) => <StorageRowMenu member={r.member} onChangeLimit={() => onChangeLimit(r.member)} />,
    },
  ];

  const counts = { near: rows.filter(isNear).length, own: rows.filter((r) => r.mode !== 'default').length };
  return (
    <div className="grid gap-4">
      <StorageTiles overview={overview} rows={rows} />
      <DefaultLine defaultBytes={overview.defaultLimitBytes} onChangeDefault={onChangeDefault} />
      <ListToolbar
        search={query}
        onSearchChange={setQuery}
        searchLabel={t('filter_placeholder')}
        filters={(
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('filters_label')}>
            <FilterChip label={t('filter_all')} count={rows.length} active={filter === 'all'} onClick={() => setFilter('all')} />
            <FilterChip label={t('storage_filter_near')} count={counts.near} active={filter === 'near'} onClick={() => setFilter('near')} />
            <FilterChip label={t('storage_filter_own')} count={counts.own} active={filter === 'own'} onClick={() => setFilter('own')} />
          </div>
        )}
        action={<span className="text-meta text-text-muted">{t('storage_sorted')}</span>}
      />
      <TablePanel page={1} pageSize={Math.max(1, shown.length)} total={shown.length} onPage={() => {}}>
        <DataTable
          columns={columns}
          rows={shown}
          rowKey={(r) => r.member.Id}
          rowClassName={(r) => (r.member.Status === 'revoked' ? 'opacity-70' : undefined)}
          empty={<p className="m-0 px-4 py-8 text-center text-sm text-text-muted">{t('empty_filtered')}</p>}
        />
      </TablePanel>
    </div>
  );
}

/** Phone Storage view: the summary line, then one row per person with a meter. */
export function MobileStorage({ members, overview, failed, onRetry, onOpen, onChangeDefault }: {
  members: MemberListRow[];
  overview: StorageOverview | null;
  failed: boolean;
  onRetry: () => void;
  onOpen: (m: MemberListRow) => void;
  onChangeDefault: () => void;
}) {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  const locale = useLocale();
  const rows = useMemo(() => (overview ? storageRows(members, overview.defaultLimitBytes) : []), [members, overview]);
  if (failed && !overview) return <div className="md:hidden p-4"><InlineDataError message={t('storage_failed')} retryLabel={tc('retry')} onRetry={onRetry} /></div>;
  if (!overview) return null;
  return (
    <div className="md:hidden">
      <p className="m-0 px-4 pt-2 pb-1 text-meta text-text-muted">
        {overview.disk
          ? t('storage_phone_summary', { used: formatMediaBytes(overview.totalBytes, locale), free: formatMediaBytes(overview.disk.freeBytes, locale) })
          : t('storage_phone_summary_no_disk', { used: formatMediaBytes(overview.totalBytes, locale) })}
      </p>
      <DefaultLine defaultBytes={overview.defaultLimitBytes} onChangeDefault={onChangeDefault} className="px-4 pb-2 text-meta!" />
      {rows.map((r, i) => (
        <MobileRow
          key={r.member.Id}
          divided={i > 0}
          onClick={() => onOpen(r.member)}
          className={r.member.Status === 'revoked' ? 'opacity-60 min-h-16' : 'min-h-16'}
          lead={<MemberAvatar member={r.member} size={36} />}
          label={<span className="block truncate serif text-md font-semibold">{memberName(r.member)}</span>}
          sub={(
            <span className="grid gap-1">
              <span className="block truncate">
                {r.member.TreesOwned === 0
                  ? t('storage_none')
                  : r.limit === null
                    ? t('storage_used_no_limit', { used: formatMediaBytes(r.used, locale) })
                    : t('storage_used_of', { used: formatMediaBytes(r.used, locale), limit: formatMediaBytes(r.limit, locale) })}
              </span>
              {r.member.TreesOwned > 0 && <LimitMeter row={r} />}
            </span>
          )}
        />
      ))}
    </div>
  );
}
