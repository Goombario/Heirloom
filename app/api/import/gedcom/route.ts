import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth/get-user-from-request';
import { rateLimit } from '@/lib/rate-limit';
import { ValidationError } from '@/lib/validation';
import { AccessError } from '@/lib/data/errors';
import { parseIdParam } from '@/lib/utils/parse-id';
import { previewGedcomService, importGedcomService } from '@/lib/services/gedcom';

export async function POST(request: NextRequest) {
    try {
        const user = await getUserFromRequest();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { searchParams } = new URL(request.url);
        const mode = (searchParams.get('mode') || 'overwrite') as 'overwrite' | 'merge';
        const dryRun = searchParams.get('dryRun') === 'true';
        const requestedTreeId = parseIdParam(searchParams.get('treeId'));
        const requestedOwnerId = parseIdParam(searchParams.get('ownerId'));

        // Preview is a read-only parse and is also used as the ZIP media safety
        // check immediately before an import. Keep it out of the destructive
        // import budget so repeated previews cannot strand a valid import with
        // HTTP 429 (especially after switching trees while testing).
        const rateKey = dryRun ? `${user.id}:import-preview` : `${user.id}:import`;
        const rateLimitMax = dryRun ? 30 : 5;
        const { success } = rateLimit(rateKey, rateLimitMax, 15 * 60 * 1000);
        if (!success) {
            return NextResponse.json({ error: 'Too many import requests. Please try again later.' }, { status: 429 });
        }

        const formData = await request.formData();
        const file = formData.get('file') as File;

        if (!file) {
            return NextResponse.json({ error: 'No file provided' }, { status: 400 });
        }

        const casesJsonField = formData.get('casesJson') as string | null;
        const mediaJsonField = formData.get('mediaJson') as string | null;
        const sourcesJsonField = formData.get('sourcesJson') as string | null;
        const placesJsonField = formData.get('placesJson') as string | null;
        const archiveManifestField = formData.get('archiveManifest') as string | null;
        let archiveManifest: string[] | undefined;
        if (archiveManifestField !== null) {
            let parsedManifest: unknown;
            try {
                parsedManifest = JSON.parse(archiveManifestField);
            } catch (parseErr) {
                throw new ValidationError(`archiveManifest is not valid JSON: ${(parseErr as Error).message}`);
            }
            if (!Array.isArray(parsedManifest) || !parsedManifest.every((entry) => typeof entry === 'string')) {
                throw new ValidationError('archiveManifest must be a JSON array of strings');
            }
            archiveManifest = parsedManifest;
        }

        if (dryRun) {
            const result = await previewGedcomService({
                file,
                mode,
                mediaJson: mediaJsonField,
                sourcesJson: sourcesJsonField,
                currentUserId: user.id,
            });
            return NextResponse.json(result);
        }

        const params = {
            file,
            mode,
            casesJson: casesJsonField,
            mediaJson: mediaJsonField,
            sourcesJson: sourcesJsonField,
            placesJson: placesJsonField,
            archiveManifest,
            currentUserId: user.id,
            requestedTreeId,
            requestedOwnerId,
        };

        // A client that asks for NDJSON gets the import's progress as it runs
        // (#314): one `{"progress":…}` line per report, then one `{"result":…}`
        // or `{"error":…,"status":…}` line. Everything above (auth, rate limit,
        // form checks) has already answered with a normal status.
        if (request.headers.get('accept')?.includes(NDJSON)) {
            return streamImport(params);
        }

        const result = await importGedcomService(params);
        return NextResponse.json(result);

    } catch (error) {
        const { status, body } = importErrorResponse(error);
        return NextResponse.json(body, { status });
    }
}

const NDJSON = 'application/x-ndjson';

/** Runs the import and streams its progress, then its result or error, one JSON object per line. */
function streamImport(params: Parameters<typeof importGedcomService>[0]): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
            let open = true;
            const send = (line: unknown) => {
                if (!open) return;
                // A closed connection must not fail the import: it still commits.
                try { controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { open = false; }
            };
            try {
                const result = await importGedcomService({ ...params, onProgress: (progress) => send({ progress }) });
                send({ result });
            } catch (error) {
                const { status, body } = importErrorResponse(error);
                send({ ...body, status });
            }
            if (open) {
                try { controller.close(); } catch { /* already closed by the client */ }
            }
        },
    });
    return new Response(stream, {
        headers: {
            'Content-Type': `${NDJSON}; charset=utf-8`,
            // Ask proxies not to hold the lines back; if one does, the client still
            // gets every line at the end, just without live progress.
            'Cache-Control': 'no-cache, no-transform',
            'X-Accel-Buffering': 'no',
        },
    });
}

/** The status and body an import failure answers with, in either reply shape. */
function importErrorResponse(error: unknown): { status: number; body: Record<string, unknown> } {
    if (error instanceof ValidationError) {
        return { status: 400, body: { error: error.message } };
    }
    if (error instanceof AccessError) {
        return { status: 403, body: { error: error.message } };
    }

    const errorId = `gedcom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const message = error instanceof Error ? error.message : String(error);

    if (
        message.includes('parseGedcom') ||
        message.toLowerCase().includes('invalid gedcom') ||
        message.toLowerCase().includes('malformed')
    ) {
        console.error(`[${errorId}] Invalid GEDCOM:`, error);
        return { status: 400, body: { error: `Invalid GEDCOM file: ${message}`, errorId } };
    }

    const pgCode = typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : null;
    if (pgCode && pgCode.startsWith('23')) {
        console.error(`[${errorId}] GEDCOM import conflict (${pgCode}):`, error);
        // The raw constraint text names tables and keys; it stays in the log (#874).
        return { status: 409, body: { error: 'The file contains conflicting records and could not be imported.', errorId, code: pgCode } };
    }

    console.error(`[${errorId}] Error importing GEDCOM:`, error);
    return { status: 500, body: { error: 'Failed to import GEDCOM file', errorId } };
}
