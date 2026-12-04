import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { SCHEMA_VERSION } from '@/lib/db/init-schema';

/**
 * Guard: the hosted server backs up before an upgrade only when the stored
 * version is below SCHEMA_VERSION (#355, ADR 0060). The membership tables sit
 * outside initializeSchema, so a change to them must bump SCHEMA_VERSION too,
 * or it runs on the next start with no backup.
 *
 * This fingerprints lib/db/init-membership.ts with the version it was taken at.
 * After an INTENTIONAL change: bump SCHEMA_VERSION, then paste the new
 * fingerprint and version from the failure message below. A comment-only edit
 * trips it too; then update the fingerprint and keep the version.
 */
const RECORDED = { fingerprint: 'fae7eab55ff6c2ebbd2f9dd3c9a5ef7b4cb22307d84330930ac8ebe7b91028a4', schemaVersion: 79 };

describe('membership schema guard', () => {
    it('init-membership.ts changes only with a SCHEMA_VERSION bump', () => {
        const src = readFileSync(path.resolve(process.cwd(), 'lib/db/init-membership.ts'), 'utf-8');
        const actual = createHash('sha256').update(src).digest('hex');
        if (actual !== RECORDED.fingerprint) {
            throw new Error(
                '\nlib/db/init-membership.ts changed.\n' +
                (SCHEMA_VERSION === RECORDED.schemaVersion
                    ? '  1. If it changes what the server creates or rewrites, bump SCHEMA_VERSION in lib/db/init-schema.ts.\n'
                    : '') +
                `  2. Set RECORDED in this test to { fingerprint: '${actual}', schemaVersion: ${SCHEMA_VERSION} }.\n`,
            );
        }
        expect(RECORDED.schemaVersion).toBeLessThanOrEqual(SCHEMA_VERSION);
    });
});
