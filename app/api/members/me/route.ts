import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth/get-user-from-request';
import { getMyMembershipService } from '@/lib/services/members';
import { handleApiError } from '@/lib/api/handle-error';

/**
 * GET /api/members/me — `{ isAdmin, requests }`, so the menus know whether to offer
 * Members and how many requests from members wait (#494).
 */
export async function GET() {
    try {
        const user = await getUserFromRequest();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        return NextResponse.json(await getMyMembershipService(user));
    } catch (error) {
        return handleApiError(error, 'Failed to load membership');
    }
}
