import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth/get-user-from-request';
import { readJsonObject } from '@/lib/api/read-json';
import { parseIdParam } from '@/lib/utils/parse-id';
import { handleApiError } from '@/lib/api/handle-error';
import {
    duplicateFamilyForPersonService, familyMergeCandidatesService, mergeFamiliesService, previewFamilyMergeService,
} from '@/lib/services/record-merge';

/**
 * Family merge (#489). `?a=&b=`: the two families side by side. `?candidates=ID`:
 * the families that could merge with one. `?person=ID`: two families of that
 * person with the same partner, offered after a person merge.
 */
export async function GET(request: NextRequest) {
    const user = await getUserFromRequest();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const scope = {
        requestedTreeId: parseIdParam(searchParams.get('treeId')),
        requestedOwnerId: parseIdParam(searchParams.get('ownerId')),
        currentUserId: user.id,
    };
    try {
        if (searchParams.has('candidates')) {
            const familyId = parseIdParam(searchParams.get('candidates'));
            if (familyId === null) return NextResponse.json({ error: 'A family id is required' }, { status: 400 });
            return NextResponse.json({ candidates: await familyMergeCandidatesService({ ...scope, familyId }) });
        }
        if (searchParams.has('person')) {
            const personId = parseIdParam(searchParams.get('person'));
            if (personId === null) return NextResponse.json({ error: 'A person id is required' }, { status: 400 });
            return NextResponse.json({ pair: await duplicateFamilyForPersonService({ ...scope, personId }) });
        }
        const aId = parseIdParam(searchParams.get('a'));
        const bId = parseIdParam(searchParams.get('b'));
        if (aId === null || bId === null) return NextResponse.json({ error: 'Two family ids are required' }, { status: 400 });
        return NextResponse.json(await previewFamilyMergeService({ ...scope, aId, bId }));
    } catch (error) {
        return handleApiError(error, 'Failed to compare families');
    }
}

/** Merge `otherId` into `keptId` (#489, ADR 0064): `{ keptId, otherId, take, children }`. */
export async function POST(request: NextRequest) {
    const user = await getUserFromRequest();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    let body: Record<string, unknown>;
    try {
        body = await readJsonObject(request);
    } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }
    const keptId = parseIdParam(body.keptId as string | number | null | undefined);
    const otherId = parseIdParam(body.otherId as string | number | null | undefined);
    if (keptId === null || otherId === null) return NextResponse.json({ error: 'keptId and otherId are required' }, { status: 400 });

    const { searchParams } = new URL(request.url);
    try {
        return NextResponse.json(await mergeFamiliesService({
            keptId,
            otherId,
            take: body.take,
            children: body.children,
            requestedTreeId: parseIdParam(searchParams.get('treeId')),
            requestedOwnerId: parseIdParam(searchParams.get('ownerId')),
            currentUserId: user.id,
        }));
    } catch (error) {
        return handleApiError(error, 'Failed to merge families');
    }
}
