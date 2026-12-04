import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth/get-user-from-request';
import { parseIdParam } from '@/lib/utils/parse-id';
import { handleApiError } from '@/lib/api/handle-error';
import { getFanFactsService } from '@/lib/services/fan-facts';

/** The fan chart's colour views (#394): birth country and research counts per person. */
export async function GET(request: NextRequest) {
    try {
        const user = await getUserFromRequest();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { searchParams } = new URL(request.url);
        const requestedTreeId = parseIdParam(searchParams.get('treeId'));
        const requestedOwnerId = parseIdParam(searchParams.get('ownerId'));

        const facts = await getFanFactsService({ requestedTreeId, requestedOwnerId, currentUserId: user.id });
        return NextResponse.json(facts);
    } catch (error) {
        return handleApiError(error, 'Failed to fetch fan chart facts');
    }
}
