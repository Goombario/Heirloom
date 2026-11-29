import { readJsonObject } from '@/lib/api/read-json';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, isDesktopMode } from '@/lib/auth/get-user-from-request';
import { getStorageOverviewService, setDefaultMediaLimitService } from '@/lib/services/members';
import { handleApiError } from '@/lib/api/handle-error';

/** The Admin page's Storage tab (#288, #292): admin only. The service re-checks the caller. */
const DESKTOP_DISABLED = () => NextResponse.json({ error: 'Storage limits are not available in desktop mode' }, { status: 404 });

/** GET /api/members/storage — the default limit, media on the server, and the media disk. */
export async function GET() {
    if (isDesktopMode()) return DESKTOP_DISABLED();
    try {
        const user = await getUserFromRequest();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        return NextResponse.json(await getStorageOverviewService(user));
    } catch (error) {
        return handleApiError(error, 'Failed to load storage');
    }
}

/** PUT /api/members/storage — `{ defaultLimitBytes }`: the limit for everyone without their own. */
export async function PUT(request: NextRequest) {
    if (isDesktopMode()) return DESKTOP_DISABLED();
    try {
        const user = await getUserFromRequest();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const body = await readJsonObject(request).catch(() => ({})) as { defaultLimitBytes?: unknown };
        const defaultLimitBytes = await setDefaultMediaLimitService({ caller: user, bytes: body.defaultLimitBytes });
        return NextResponse.json({ defaultLimitBytes });
    } catch (error) {
        return handleApiError(error, 'Failed to change the default limit');
    }
}
