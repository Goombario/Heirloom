import { readJsonObject } from '@/lib/api/read-json';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, isDesktopMode } from '@/lib/auth/get-user-from-request';
import { declineMemberRequestService, listMemberRequestsService } from '@/lib/services/members';
import { handleApiError } from '@/lib/api/handle-error';

const DESKTOP_DISABLED = () => NextResponse.json({ error: 'Members are not available in desktop mode' }, { status: 404 });

/**
 * GET /api/members/requests — `{ requests, count }` (#494): addresses that members
 * shared a tree with and that aren't on the members list. Admin only.
 */
export async function GET() {
    if (isDesktopMode()) return DESKTOP_DISABLED();
    try {
        const user = await getUserFromRequest();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        return NextResponse.json(await listMemberRequestsService(user));
    } catch (error) {
        return handleApiError(error, 'Failed to load requests');
    }
}

/** DELETE /api/members/requests `{ email }` — Decline: the waiting shares for that address go. Admin only. */
export async function DELETE(request: NextRequest) {
    if (isDesktopMode()) return DESKTOP_DISABLED();
    try {
        const user = await getUserFromRequest();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const body = await readJsonObject(request).catch(() => ({})) as { email?: unknown };
        return NextResponse.json(await declineMemberRequestService({ caller: user, email: body.email }));
    } catch (error) {
        return handleApiError(error, 'Failed to decline the request');
    }
}
