import { describe, expect, it } from 'vitest';
import { authProviders, signInButtons, signInProviderKey } from '@/lib/auth/providers';
import { isProfileEmailVerified, MICROSOFT_PERSONAL_TENANT } from '@/lib/auth/verified-email';

/** Sign-in providers from settings and which addresses they vouch for (#76, ADR 0062). */

const GOOGLE_ENV = { AUTH_GOOGLE_ID: 'g-id', AUTH_GOOGLE_SECRET: 'g-secret' };
const MS_ENV = { AUTH_MICROSOFT_ENTRA_ID_ID: 'm-id', AUTH_MICROSOFT_ENTRA_ID_SECRET: 'm-secret' };
const OIDC_ENV = { AUTH_OIDC_ISSUER: 'https://login.example.org/', AUTH_OIDC_ID: 'o-id', AUTH_OIDC_SECRET: 'o-secret', AUTH_OIDC_NAME: 'Northfield Archives' };

type ProviderLike = { id: string; type: string; issuer?: string; options?: Record<string, unknown> };
const ids = (env: Record<string, string>) => (authProviders(env) as unknown as ProviderLike[]).map((p) => p.id);

describe('providers from settings', () => {
  it('offers nothing with no settings, so Google is no longer required', () => {
    expect(authProviders({})).toEqual([]);
    expect(signInButtons({})).toEqual([]);
  });

  it('needs both the id and the secret, and ignores blank values', () => {
    expect(ids({ AUTH_GOOGLE_ID: 'g-id' })).toEqual([]);
    expect(ids({ ...MS_ENV, AUTH_MICROSOFT_ENTRA_ID_SECRET: '  ' })).toEqual([]);
    expect(ids({ AUTH_OIDC_ID: 'o', AUTH_OIDC_SECRET: 's' })).toEqual([]);
  });

  it('offers each one set up, in the page’s order', () => {
    expect(ids({ ...OIDC_ENV, ...MS_ENV, ...GOOGLE_ENV })).toEqual(['google', 'microsoft-entra-id', 'oidc']);
    expect(signInButtons({ ...OIDC_ENV, ...MS_ENV, ...GOOGLE_ENV })).toEqual([
      { id: 'google' }, { id: 'microsoft-entra-id' }, { id: 'oidc', name: 'Northfield Archives' },
    ]);
    expect(signInButtons({ ...OIDC_ENV, AUTH_OIDC_NAME: ' ' })).toEqual([{ id: 'oidc' }]);
  });

  it('asks Microsoft for no Graph access and defaults to any Microsoft account', () => {
    const [ms] = authProviders(MS_ENV) as unknown as ProviderLike[];
    const opts = ms.options as { issuer: string; authorization: { params: { scope: string } }; profile: (p: Record<string, unknown>) => unknown };
    expect(opts.issuer).toBe('https://login.microsoftonline.com/common/v2.0');
    expect(opts.authorization.params.scope).toBe('openid profile email');
    expect(opts.profile({ sub: 's', name: 'Ada', email: 'ada@example.org' })).toEqual({ id: 's', name: 'Ada', email: 'ada@example.org', image: null });
    const [single] = authProviders({ ...MS_ENV, AUTH_MICROSOFT_ENTRA_ID_ISSUER: 'https://login.microsoftonline.com/t-1/v2.0' }) as unknown as ProviderLike[];
    expect((single.options as { issuer: string }).issuer).toBe('https://login.microsoftonline.com/t-1/v2.0');
  });

  it('builds the generic OIDC login from its issuer, without a trailing slash', () => {
    const [oidc] = authProviders(OIDC_ENV) as unknown as ProviderLike[];
    expect(oidc).toMatchObject({ id: 'oidc', type: 'oidc', issuer: 'https://login.example.org', name: 'Northfield Archives' });
  });

  it('stores the generic login under its issuer, so another issuer’s subjects never match', () => {
    expect(signInProviderKey('google', { iss: 'https://accounts.google.com' }, {})).toBe('google');
    expect(signInProviderKey('microsoft-entra-id', {}, {})).toBe('microsoft-entra-id');
    expect(signInProviderKey('oidc', { iss: 'https://login.example.org/' }, {})).toBe('oidc:https://login.example.org');
    expect(signInProviderKey('oidc', {}, OIDC_ENV)).toBe('oidc:https://login.example.org');
  });
});

describe('which addresses a provider vouches for', () => {
  const email = 'ada@example.org';

  it('Google: its email_verified flag, and only a boolean true', () => {
    expect(isProfileEmailVerified('google', { email, email_verified: true }, {})).toBe(true);
    expect(isProfileEmailVerified('google', { email, email_verified: 'true' }, {})).toBe(false);
    expect(isProfileEmailVerified('google', { email }, {})).toBe(false);
  });

  it('no address, or an unknown provider, is never verified', () => {
    expect(isProfileEmailVerified('google', { email_verified: true }, {})).toBe(false);
    expect(isProfileEmailVerified('google', { email: ' ', email_verified: true }, {})).toBe(false);
    expect(isProfileEmailVerified('github', { email, email_verified: true }, {})).toBe(false);
    expect(isProfileEmailVerified(undefined, { email, email_verified: true }, {})).toBe(false);
  });

  it('Microsoft: not on its own, since each organization’s admin sets the address', () => {
    expect(isProfileEmailVerified('microsoft-entra-id', { email, tid: 'some-tenant' }, {})).toBe(false);
    expect(isProfileEmailVerified('microsoft-entra-id', { email, tid: MICROSOFT_PERSONAL_TENANT }, {})).toBe(false);
  });

  it('Microsoft: a domain its own organization verified (xms_edov), or email_verified', () => {
    expect(isProfileEmailVerified('microsoft-entra-id', { email, xms_edov: true }, {})).toBe(true);
    expect(isProfileEmailVerified('microsoft-entra-id', { email, xms_edov: 'true' }, {})).toBe(false);
    expect(isProfileEmailVerified('microsoft-entra-id', { email, email_verified: true }, {})).toBe(true);
  });

  it('Microsoft: a tenant the site trusts, with `personal` naming personal accounts', () => {
    const env = { AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS: ' personal , AAAA-bbbb ' };
    expect(isProfileEmailVerified('microsoft-entra-id', { email, tid: MICROSOFT_PERSONAL_TENANT }, env)).toBe(true);
    expect(isProfileEmailVerified('microsoft-entra-id', { email, tid: 'aaaa-BBBB' }, env)).toBe(true);
    expect(isProfileEmailVerified('microsoft-entra-id', { email, tid: 'cccc' }, env)).toBe(false);
    expect(isProfileEmailVerified('microsoft-entra-id', { email }, env)).toBe(false);
  });

  it('an organization’s login: its flag, or every address when the site trusts its issuer', () => {
    expect(isProfileEmailVerified('oidc', { email }, {})).toBe(false);
    expect(isProfileEmailVerified('oidc', { email, email_verified: true }, {})).toBe(true);
    expect(isProfileEmailVerified('oidc', { email }, { AUTH_OIDC_TRUST_EMAIL: 'TRUE' })).toBe(true);
    expect(isProfileEmailVerified('oidc', { email }, { AUTH_OIDC_TRUST_EMAIL: 'yes' })).toBe(false);
  });
});
