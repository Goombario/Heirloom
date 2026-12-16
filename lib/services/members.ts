import { getClient } from '@/lib/db/connection';
import { statfs } from 'fs/promises';
import {
    countActiveAdmins, countMemberRequests, countMembersOnDefaultLimit, deleteInvitation, deleteMemberRequests, getMemberAccess, getMemberForUpdate, getMemberLog,
    getServerMediaTotals, hasAnyMembers, insertInvitation, insertMemberLog, isActiveAdmin, isEmailActiveMember, listMemberRequests, listMembers,
    getMemberStatusesByEmail, lockMembership, saveDefaultMediaLimit, updateMemberMediaLimit, updateMemberRole, updateMemberStatus,
    type MediaLimitMode, type MediaLimitSetting, type MemberListRow, type MemberLogRow, type MemberRole, type MemberRow,
} from '@/lib/db/queries/members';
import { getStoredDefaultMediaLimit } from '@/lib/db/queries/media-quota';
import { getDataDir } from '@/lib/data-dir';
import { defaultMediaLimit } from '@/lib/services/media-quota';
import type { Queryable } from '@/lib/db/queries/audit-capture';
import { normalizeEmail } from '@/lib/auth/allowed-emails';
import { isMembershipOpen } from '@/lib/auth/membership';
import { AccessError, MembershipConflictError, NotFoundError } from '@/lib/data/errors';
import { ValidationError } from '@/lib/validation';

/**
 * The Members page's business rules (#656, ADR 0029). Every function takes the
 * caller from `getUserFromRequest` and re-checks that they are an active admin:
 * hiding the menu item is not the control. Every write runs in one transaction
 * that serialises membership changes, writes the admin log, and re-counts admins.
 */

export interface MembersCaller {
    id: number;
}

const ROLES: readonly MemberRole[] = ['admin', 'member'];
/** Loose on purpose: the sign-in provider decides what an address is. This only catches typos. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL = 320;

function hostedOnly(): void {
    if (process.env.DESKTOP_MODE === 'true') throw new NotFoundError('Members are not available here');
}

/** Throws AccessError unless the caller is an active admin. */
export async function requireAdmin(caller: MembersCaller): Promise<void> {
    hostedOnly();
    const access = await getMemberAccess(caller.id);
    if (access.status !== 'active' || access.role !== 'admin') {
        throw new AccessError('Only an admin can manage members');
    }
}

/** For the menus: whether to show Members. False rather than an error for anyone else. */
export async function getMyMembershipService(caller: MembersCaller): Promise<{ isAdmin: boolean; requests: number }> {
    if (process.env.DESKTOP_MODE === 'true') return { isAdmin: false, requests: 0 };
    const access = await getMemberAccess(caller.id);
    const isAdmin = access.status === 'active' && access.role === 'admin';
    // Requests from members (#494): what the dot on an admin's avatar counts.
    return { isAdmin, requests: isAdmin ? await countMemberRequests(caller.id) : 0 };
}

export async function listMembersService(caller: MembersCaller): Promise<{ members: MemberListRow[]; count: number }> {
    await requireAdmin(caller);
    const members = await listMembers();
    return { members, count: members.length };
}

export async function listMemberLogService(params: {
    caller: MembersCaller;
    page: number | null;
    pageSize: number | null;
}): Promise<{ entries: MemberLogRow[]; count: number }> {
    await requireAdmin(params.caller);
    const pageSize = Math.min(Math.max(params.pageSize ?? 50, 1), 200);
    const page = Math.max(params.page ?? 1, 1);
    return getMemberLog(pageSize, (page - 1) * pageSize);
}

function parseRole(role: unknown): MemberRole {
    if (typeof role !== 'string' || !ROLES.includes(role as MemberRole)) {
        throw new ValidationError('Role must be "admin" or "member"');
    }
    return role as MemberRole;
}

function parseEmail(email: unknown): string {
    if (typeof email !== 'string') throw new ValidationError('Email is required');
    const normalized = normalizeEmail(email);
    if (!normalized) throw new ValidationError('Email is required');
    if (normalized.length > MAX_EMAIL || !EMAIL_SHAPE.test(normalized)) {
        throw new ValidationError('Enter a valid email address');
    }
    return normalized;
}

/** One membership change: the lock, the caller's re-check, the work, then commit. */
async function inMembershipTransaction<T>(caller: MembersCaller, work: (client: Queryable) => Promise<T>): Promise<T> {
    await requireAdmin(caller);
    const client = await getClient();
    try {
        await client.query('BEGIN');
        await lockMembership(client);
        // Re-checked under the lock: an admin demoted a moment ago can't act.
        if (!(await isActiveAdmin(caller.id, client))) throw new AccessError('Only an admin can manage members');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

async function lockedMember(id: number, client: Queryable): Promise<MemberRow> {
    const member = await getMemberForUpdate(id, client);
    if (!member) throw new NotFoundError('Member not found');
    return member;
}

/** Refuses a change that would leave no active admin. */
async function assertNotLastAdmin(member: MemberRow, client: Queryable): Promise<void> {
    if (member.Role !== 'admin' || member.Status !== 'active') return;
    if (await countActiveAdmins(client) <= 1) {
        throw new MembershipConflictError('last_admin', 'This is the only admin. Make someone else an admin first.');
    }
}

/** Invite: an `invited` row for the address. No email is sent (ADR 0029). */
export async function inviteMemberService(params: { caller: MembersCaller; email: unknown; role: unknown }): Promise<MemberRow> {
    const email = parseEmail(params.email);
    const role = parseRole(params.role ?? 'member');
    return inMembershipTransaction(params.caller, async (client) => {
        const member = await insertInvitation({ email, role, invitedBy: params.caller.id }, client);
        if (!member) throw new MembershipConflictError('already_listed', 'That address is already on the list');
        await insertMemberLog({ action: 'invited', memberId: member.Id, email, role, actorId: params.caller.id }, client);
        return member;
    });
}

/** Make admin / Make member. Works on invited and active rows; never leaves no admin. */
export async function changeMemberRoleService(params: { caller: MembersCaller; memberId: number; role: unknown }): Promise<MemberRow> {
    const role = parseRole(params.role);
    return inMembershipTransaction(params.caller, async (client) => {
        const member = await lockedMember(params.memberId, client);
        if (member.Status === 'revoked') {
            throw new MembershipConflictError('wrong_status', 'Restore access before changing the role');
        }
        if (member.Role === role) return member;
        if (role === 'member') await assertNotLastAdmin(member, client);
        const updated = await updateMemberRole(member.Id, role, client);
        await insertMemberLog({ action: 'role_changed', memberId: member.Id, email: member.Email, role, actorId: params.caller.id }, client);
        return updated;
    });
}

/** Revoke access: the row stays (for Restore), and nothing else is deleted. */
export async function revokeMemberService(params: { caller: MembersCaller; memberId: number }): Promise<MemberRow> {
    return inMembershipTransaction(params.caller, async (client) => {
        const member = await lockedMember(params.memberId, client);
        if (member.Status !== 'active') {
            throw new MembershipConflictError('wrong_status', 'Only an active member can be revoked');
        }
        await assertNotLastAdmin(member, client);
        const updated = await updateMemberStatus(member.Id, 'revoked', client);
        await insertMemberLog({ action: 'revoked', memberId: member.Id, email: member.Email, role: member.Role, actorId: params.caller.id }, client);
        return updated;
    });
}

/** Restore access: a revoked row is active again, with no re-invite. */
export async function restoreMemberService(params: { caller: MembersCaller; memberId: number }): Promise<MemberRow> {
    return inMembershipTransaction(params.caller, async (client) => {
        const member = await lockedMember(params.memberId, client);
        if (member.Status !== 'revoked') {
            throw new MembershipConflictError('wrong_status', 'Only revoked access can be restored');
        }
        const updated = await updateMemberStatus(member.Id, 'active', client);
        await insertMemberLog({ action: 'restored', memberId: member.Id, email: member.Email, role: member.Role, actorId: params.caller.id }, client);
        return updated;
    });
}

/** Cancel an invitation that was never used: its row is deleted. */
export async function cancelInviteService(params: { caller: MembersCaller; memberId: number }): Promise<void> {
    await inMembershipTransaction(params.caller, async (client) => {
        const member = await lockedMember(params.memberId, client);
        if (member.Status !== 'invited') {
            throw new MembershipConflictError('wrong_status', 'Only an open invitation can be cancelled');
        }
        await deleteInvitation(member.Id, client);
        await insertMemberLog({ action: 'cancelled', memberId: member.Id, email: member.Email, role: member.Role, actorId: params.caller.id }, client);
    });
}

/**
 * The Share tree warning: can this address use a share yet? Any signed-in user may
 * ask (it's their own tree they're sharing); the answer is one boolean. `canInvite`
 * tells the dialog whether to offer "Invite them too".
 */
export async function shareRecipientStatusService(params: { caller: MembersCaller; email: unknown }): Promise<{
    member: boolean;
    canInvite: boolean;
    /** An admin has already invited the address (#494): it waits for their first sign-in. */
    invited: boolean;
}> {
    hostedOnly();
    const email = parseEmail(params.email);
    const [access, any] = await Promise.all([getMemberAccess(params.caller.id), hasAnyMembers()]);
    if (isMembershipOpen(any)) return { member: true, canInvite: false, invited: false };
    const isAdmin = access.status === 'active' && access.role === 'admin';
    const [member, statuses] = await Promise.all([isEmailActiveMember(email), getMemberStatusesByEmail([email])]);
    return { member, canInvite: isAdmin, invited: !member && statuses.get(email) === 'invited' };
}

// ── Requests from members (#494) ────────────────────────────────────────────

/** One address members asked for, with each waiting share that asks for it. */
export interface MemberRequest {
    email: string;
    asks: {
        pendingId: number;
        treeId: number;
        treeName: string | null;
        permission: 'view' | 'contribute' | 'edit';
        createdAt: string;
        askedBy: { id: number; name: string | null; email: string | null };
    }[];
}

/** The Requests panel: waiting shares to addresses with no member row, grouped by address. */
export async function listMemberRequestsService(caller: MembersCaller): Promise<{ requests: MemberRequest[]; count: number }> {
    await requireAdmin(caller);
    const byEmail = new Map<string, MemberRequest>();
    for (const row of await listMemberRequests(caller.id)) {
        const request = byEmail.get(row.Email) ?? { email: row.Email, asks: [] };
        request.asks.push({
            pendingId: row.PendingId,
            treeId: row.TreeId,
            treeName: row.TreeName,
            permission: row.Permission,
            createdAt: row.CreatedAt,
            askedBy: { id: row.OwnerId, name: row.OwnerName, email: row.OwnerEmail },
        });
        byEmail.set(row.Email, request);
    }
    const requests = [...byEmail.values()];
    return { requests, count: requests.length };
}

/**
 * Decline: the waiting shares that ask for this address go, so the member sees it
 * gone from their Share dialog. Nothing is logged: a patch release adds no log
 * action (ADR 0057); #495 adds the log line and a reason.
 */
export async function declineMemberRequestService(params: { caller: MembersCaller; email: unknown }): Promise<{ declined: number }> {
    const email = parseEmail(params.email);
    return inMembershipTransaction(params.caller, async (client) => {
        const declined = await deleteMemberRequests(params.caller.id, email, client);
        if (declined === 0) throw new NotFoundError('That request is no longer waiting');
        return { declined };
    });
}

// ── Storage (#288, #292, ADR 0055) ──────────────────────────────────────────

/** The largest limit the panel takes: 10 TB. Anything above is a typo. */
const MAX_LIMIT_BYTES = 10 * 1024 ** 4;
const LIMIT_MODES: readonly MediaLimitMode[] = ['default', 'own', 'none'];

export interface StorageOverview {
    /** The limit everyone without their own gets. */
    defaultLimitBytes: number;
    /** Whether an admin saved it here (else it is the starting default). */
    defaultSaved: boolean;
    /** Media on this server: every tree's bytes. */
    totalBytes: number;
    treeCount: number;
    /** The media disk, when the server can read it. */
    disk: { freeBytes: number; totalBytes: number } | null;
}

/** Free and total bytes on the volume that holds uploads, or null where it can't be read. */
async function readMediaDisk(): Promise<StorageOverview['disk']> {
    try {
        const s = await statfs(getDataDir());
        return { freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) };
    } catch {
        return null;
    }
}

async function currentDefault(exec?: Queryable): Promise<{ bytes: number; saved: boolean }> {
    const stored = await getStoredDefaultMediaLimit(exec);
    // Hosted only (hostedOnly() ran first), so there is always a starting default.
    return { bytes: defaultMediaLimit(stored) as number, saved: stored !== null };
}

/** The Storage tab's tiles and default line. The per-person rows come with the member list. */
export async function getStorageOverviewService(caller: MembersCaller): Promise<StorageOverview> {
    await requireAdmin(caller);
    const [def, totals, disk] = await Promise.all([currentDefault(), getServerMediaTotals(), readMediaDisk()]);
    return { defaultLimitBytes: def.bytes, defaultSaved: def.saved, totalBytes: totals.bytes, treeCount: totals.trees, disk };
}

function parseLimitBytes(bytes: unknown): number {
    if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > MAX_LIMIT_BYTES) {
        throw new ValidationError('A limit must be a whole number of bytes, more than 0 and at most 10 TB');
    }
    return bytes;
}

function settingOf(member: MemberRow, defaultBytes: number): MediaLimitSetting {
    if (member.MediaUnlimited) return { mode: 'none', bytes: null };
    if (member.MediaLimitBytes !== null) return { mode: 'own', bytes: Number(member.MediaLimitBytes) };
    return { mode: 'default', bytes: defaultBytes };
}

/**
 * Change storage limit (one person): the default, their own, or none. Lowering it
 * below what they use deletes nothing; it only stops new uploads. Logged.
 */
export async function setMemberMediaLimitService(params: {
    caller: MembersCaller;
    memberId: number;
    mode: unknown;
    bytes?: unknown;
}): Promise<MemberRow> {
    if (typeof params.mode !== 'string' || !LIMIT_MODES.includes(params.mode as MediaLimitMode)) {
        throw new ValidationError('Limit must be "default", "own" or "none"');
    }
    const mode = params.mode as MediaLimitMode;
    const bytes = mode === 'own' ? parseLimitBytes(params.bytes) : null;
    return inMembershipTransaction(params.caller, async (client) => {
        const member = await lockedMember(params.memberId, client);
        const def = await currentDefault(client);
        const from = settingOf(member, def.bytes);
        const to: MediaLimitSetting = mode === 'default' ? { mode, bytes: def.bytes } : { mode, bytes };
        if (from.mode === to.mode && from.bytes === to.bytes) return member;
        const updated = await updateMemberMediaLimit(member.Id, { bytes, unlimited: mode === 'none' }, client);
        await insertMemberLog({
            action: 'limit_changed', memberId: member.Id, email: member.Email, role: member.Role, actorId: params.caller.id,
            detail: { from, to },
        }, client);
        return updated;
    });
}

/** Change default: the limit for everyone without their own. Logged with how many that is. */
export async function setDefaultMediaLimitService(params: { caller: MembersCaller; bytes: unknown }): Promise<StorageOverview['defaultLimitBytes']> {
    const bytes = parseLimitBytes(params.bytes);
    return inMembershipTransaction(params.caller, async (client) => {
        const def = await currentDefault(client);
        if (def.bytes === bytes && def.saved) return bytes;
        await saveDefaultMediaLimit(bytes, client);
        await insertMemberLog({
            action: 'default_limit_changed', memberId: null, email: null, actorId: params.caller.id,
            detail: {
                from: { mode: 'default', bytes: def.bytes },
                to: { mode: 'default', bytes },
                onDefault: await countMembersOnDefaultLimit(client),
            },
        }, client);
        return bytes;
    });
}
