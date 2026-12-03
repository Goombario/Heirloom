import { describe, it, expect, beforeEach, vi } from 'vitest';

// Server start runs the schema upgrade (#355): a refusal or a failed backup
// stops the process; anything else waits for the first request, as before.

const prepareDatabase = vi.fn<() => Promise<void>>();
vi.mock('@/lib/db/connection', () => ({ prepareDatabase }));

function named(name: string, message = name): Error {
    return Object.assign(new Error(message), { name });
}

beforeEach(() => {
    prepareDatabase.mockReset();
    process.env.DATABASE_URL = 'postgresql://localhost/test';
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('prepareDatabaseAtStart', () => {
    it('upgrades at start', async () => {
        const { prepareDatabaseAtStart } = await import('@/lib/db/prepare-at-start');
        const exit = vi.fn() as unknown as (code: number) => never;
        prepareDatabase.mockResolvedValue();
        await prepareDatabaseAtStart(exit);
        expect(prepareDatabase).toHaveBeenCalledTimes(1);
        expect(exit).not.toHaveBeenCalled();
    });

    it.each(['SchemaNewerThanCodeError', 'PreUpgradeBackupError'])('stops the server on %s', async (name) => {
        const { prepareDatabaseAtStart } = await import('@/lib/db/prepare-at-start');
        const exit = vi.fn() as unknown as (code: number) => never;
        prepareDatabase.mockRejectedValue(named(name, 'why it stopped'));
        await prepareDatabaseAtStart(exit);
        expect(exit).toHaveBeenCalledWith(1);
        expect(console.error).toHaveBeenCalledWith('[heirloom] why it stopped');
    });

    it('leaves other failures, such as a database still starting, to the first request', async () => {
        const { prepareDatabaseAtStart } = await import('@/lib/db/prepare-at-start');
        const exit = vi.fn() as unknown as (code: number) => never;
        prepareDatabase.mockRejectedValue(named('Error', 'connect ECONNREFUSED'));
        await prepareDatabaseAtStart(exit);
        expect(exit).not.toHaveBeenCalled();
    });

    it('does nothing without a database', async () => {
        const { prepareDatabaseAtStart } = await import('@/lib/db/prepare-at-start');
        delete process.env.DATABASE_URL;
        await prepareDatabaseAtStart(vi.fn() as unknown as (code: number) => never);
        expect(prepareDatabase).not.toHaveBeenCalled();
    });
});
