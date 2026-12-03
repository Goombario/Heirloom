import { readJsonObject } from '@/lib/api/read-json';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, isDesktopMode } from '@/lib/auth/get-user-from-request';
import {
    cancelInviteService, changeMemberRoleService, restoreMemberService, revokeMemberService, setMemberMediaLimitService,
} from '@/lib/services/members';
import { parseIdParam } from '@/lib/utils/parse-id';
import { handleApiError } from '@/lib/api/handle-error';

const DESKTOP_DISABLED = () => NextResponse.json({ error: 'Members are not available in desktop mode' }, { status: 404 });

/**
 * PATCH /api/members/[id] — one change per request: `{ role }` (Make admin / Make
 * member), `{ status: 'revoked' | 'active' }` (Revoke / Restore access), or
 * `{ mediaLimit: { mode: 'default' | 'own' | 'none', bytes? } }` (Change storage limit, #292).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    if (isDesktopMode()) return DESKTOP_DISABLED();
    try {
        const user = await getUserFromRequest();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

        const memberId = parseIdParam((await params).id);
        if (memberId === null) return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });

        const body = await readJsonObject(request).catch(() => ({})) as { role?: unknown; status?: unknown; mediaLimit?: unknown };
        const hasRole = body.role !== undefined;
        const hasStatus = body.status !== undefined;
        const hasLimit = body.mediaLimit !== undefined;
        if (Number(hasRole) + Number(hasStatus) + Number(hasLimit) !== 1) {
            return NextResponse.json({ error: 'Send one of role, status or mediaLimit' }, { status: 400 });
        }

        let member;
        if (hasLimit) {
            const limit = body.mediaLimit;
            if (typeof limit !== 'object' || limit === null || Array.isArray(limit)) {
                return NextResponse.json({ error: 'mediaLimit must be an object' }, { status: 400 });
            }
            const { mode, bytes } = limit as { mode?: unknown; bytes?: unknown };
            member = await setMemberMediaLimitService({ caller: user, memberId, mode, bytes });
        } else if (hasRole) {
            member = await changeMemberRoleService({ caller: user, memberId, role: body.role });
        } else if (body.status === 'revoked') {
            member = await revokeMemberService({ caller: user, memberId });
        } else if (body.status === 'active') {
            member = await restoreMemberService({ caller: user, memberId });
        } else {
            return NextResponse.json({ error: 'Status must be "revoked" or "active"' }, { status: 400 });
        }
        return NextResponse.json({ member });
    } catch (error) {
        return handleApiError(error, 'Failed to update member');
    }
}

/** DELETE /api/members/[id] — cancel an invitation that was never used. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    if (isDesktopMode()) return DESKTOP_DISABLED();
    try {
        const user = await getUserFromRequest();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

        const memberId = parseIdParam((await params).id);
        if (memberId === null) return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });

        await cancelInviteService({ caller: user, memberId });
        return NextResponse.json({ success: true });
    } catch (error) {
        return handleApiError(error, 'Failed to cancel invitation');
    }
}
