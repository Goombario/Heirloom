import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * The Node signIn and jwt callbacks for Microsoft and an organization's own login
 * (#76, ADR 0062): which sign-in method they record, which addresses count as
 * verified, and where a refused sign-in goes. Membership itself is covered in
 * membership.pglite.test.ts.
 */
type Callbacks = {
    signIn: (p: unknown) => Promise<boolean | string>;
    jwt: (p: unknown) => Promise<Record<string, unknown>>;
};
const captured = vi.hoisted(() => ({ config: null as null | { callbacks: Callbacks } }));
const admitSignIn = vi.hoisted(() => vi.fn());
const resolveOrCreateUser = vi.hoisted(() => vi.fn());

vi.mock('next-auth', () => ({
    default: (config: typeof captured.config) => {
        captured.config = config;
        return { handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() };
    },
}));
vi.mock('@/lib/auth/provision', () => ({ resolveOrCreateUser }));
vi.mock('@/lib/auth/membership', () => ({ admitSignIn }));
vi.mock('@/lib/services/sharing', () => ({ applyPendingSharesForUser: vi.fn().mockResolvedValue(0) }));
vi.mock('@/lib/db/queries/users', () => ({ getUserSummaryBySignIn: vi.fn() }));

await import('@/lib/auth/auth');
const cb = () => captured.config!.callbacks;

const MS = { sub: 'm-1', email: 'ada@example.org', name: 'Ada', tid: 'tenant-1' };

describe('signIn callback', () => {
    beforeEach(() => {
        admitSignIn.mockReset().mockResolvedValue(true);
        vi.stubEnv('DESKTOP_MODE', 'false');
    });
    afterEach(() => vi.unstubAllEnvs());

    it('sends a refused sign-in back to the sign-in page with its provider', async () => {
        admitSignIn.mockResolvedValue(false);
        await expect(cb().signIn({ account: { provider: 'microsoft-entra-id' }, profile: MS }))
            .resolves.toBe('/auth/signin?error=AccessDenied&provider=microsoft-entra-id');
    });

    it('lets an admitted sign-in through', async () => {
        await expect(cb().signIn({ account: { provider: 'microsoft-entra-id' }, profile: MS })).resolves.toBe(true);
    });

    it('treats a work address as unverified unless the site trusts its tenant', async () => {
        await cb().signIn({ account: { provider: 'microsoft-entra-id' }, profile: MS });
        expect(admitSignIn).toHaveBeenLastCalledWith(expect.objectContaining({
            signIn: { provider: 'microsoft-entra-id', subject: 'm-1' }, emailVerified: false,
        }));
        vi.stubEnv('AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS', 'tenant-1');
        await cb().signIn({ account: { provider: 'microsoft-entra-id' }, profile: MS });
        expect(admitSignIn).toHaveBeenLastCalledWith(expect.objectContaining({ emailVerified: true }));
    });

    it('records an organization’s login under its issuer', async () => {
        await cb().signIn({ account: { provider: 'oidc' }, profile: { sub: 'o-1', email: 'ada@example.org', email_verified: true, iss: 'https://login.example.org' } });
        expect(admitSignIn).toHaveBeenLastCalledWith(expect.objectContaining({
            signIn: { provider: 'oidc:https://login.example.org', subject: 'o-1' }, emailVerified: true,
        }));
    });

    it('refuses on a database error rather than letting anyone in', async () => {
        admitSignIn.mockRejectedValue(new Error('db down'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await expect(cb().signIn({ account: { provider: 'google' }, profile: { sub: 'g-1' } })).resolves.toBe(false);
    });
});

describe('jwt callback', () => {
    beforeEach(() => {
        resolveOrCreateUser.mockReset().mockResolvedValue({ id: 9, email: 'ada@example.org', name: 'Ada' });
    });
    afterEach(() => vi.unstubAllEnvs());

    it('records the issuer-qualified method and the verified flag the provider rules give', async () => {
        vi.stubEnv('AUTH_OIDC_TRUST_EMAIL', 'true');
        const token = await cb().jwt({
            token: {},
            account: { provider: 'oidc' },
            profile: { sub: 'o-1', email: 'ada@example.org', name: 'Ada', iss: 'https://login.example.org/' },
        });
        expect(token).toMatchObject({ authProvider: 'oidc:https://login.example.org', authSubject: 'o-1', userId: 9 });
        expect(resolveOrCreateUser).toHaveBeenCalledWith(expect.objectContaining({
            signIn: { provider: 'oidc:https://login.example.org', subject: 'o-1' }, emailVerified: true,
        }));
    });
});
