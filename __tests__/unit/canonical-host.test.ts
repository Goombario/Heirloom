import { describe, expect, it } from 'vitest';
import { canonicalRedirectUrl } from '@/lib/canonical-host';

const ON = { AUTH_REDIRECT_TO_CANONICAL: 'true', NEXTAUTH_URL: 'https://new.example.com' };

function headers(init: Record<string, string>): Headers {
  return new Headers(init);
}

const at = (pathname: string, search = '') => ({ pathname, search });

describe('canonicalRedirectUrl', () => {
  it('is off unless opted in', () => {
    const env = { NEXTAUTH_URL: 'https://new.example.com' };
    expect(canonicalRedirectUrl(headers({ host: 'old.example.com' }), at('/'), env)).toBeNull();
    expect(canonicalRedirectUrl(headers({ host: 'old.example.com' }), at('/'), { ...env, AUTH_REDIRECT_TO_CANONICAL: '1' })).toBeNull();
  });

  it('redirects another host to the same path and query on NEXTAUTH_URL', () => {
    const target = canonicalRedirectUrl(headers({ host: 'old.example.com' }), at('/people/12', '?tab=media'), ON);
    expect(target?.toString()).toBe('https://new.example.com/people/12?tab=media');
  });

  it('serves the canonical host, in any case and from the forwarded header', () => {
    expect(canonicalRedirectUrl(headers({ host: 'NEW.example.com' }), at('/'), ON)).toBeNull();
    expect(canonicalRedirectUrl(headers({ host: '10.0.0.5:8080', 'x-forwarded-host': 'new.example.com' }), at('/'), ON)).toBeNull();
  });

  it('treats a spelled-out default port as the canonical host', () => {
    expect(canonicalRedirectUrl(headers({ host: 'new.example.com:443' }), at('/'), ON)).toBeNull();
    expect(canonicalRedirectUrl(headers({ host: 'new.example.com:8443' }), at('/'), ON)?.host).toBe('new.example.com');
  });

  it('sends a malformed host to the canonical address', () => {
    expect(canonicalRedirectUrl(headers({ 'x-forwarded-host': 'bad host/x' }), at('/'), ON)?.host).toBe('new.example.com');
  });

  it('uses the first forwarded host', () => {
    const h = headers({ host: 'new.example.com', 'x-forwarded-host': 'old.example.com, new.example.com' });
    expect(canonicalRedirectUrl(h, at('/'), ON)?.host).toBe('new.example.com');
  });

  it('keeps a port and uses only the origin of NEXTAUTH_URL', () => {
    const env = { ...ON, NEXTAUTH_URL: 'http://localhost:3000/api/auth' };
    expect(canonicalRedirectUrl(headers({ host: 'localhost:3000' }), at('/'), env)).toBeNull();
    expect(canonicalRedirectUrl(headers({ host: '127.0.0.1:3000' }), at('/a'), env)?.toString()).toBe('http://localhost:3000/a');
  });

  it('prefers AUTH_URL over NEXTAUTH_URL', () => {
    const env = { ...ON, AUTH_URL: 'https://auth.example.com' };
    expect(canonicalRedirectUrl(headers({ host: 'new.example.com' }), at('/'), env)?.host).toBe('auth.example.com');
  });

  it('never leaves the canonical host, even for a protocol-relative path', () => {
    const target = canonicalRedirectUrl(headers({ host: 'old.example.com' }), at('//evil.example/x', '?a=1'), ON);
    expect(target?.origin).toBe('https://new.example.com');
    expect(target?.pathname).toBe('//evil.example/x');
  });

  it('never redirects the health check', () => {
    expect(canonicalRedirectUrl(headers({ host: 'healthcheck.railway.app' }), at('/api/desktop'), ON)).toBeNull();
  });

  it('does nothing without a usable address or host', () => {
    expect(canonicalRedirectUrl(headers({ host: 'old.example.com' }), at('/'), { AUTH_REDIRECT_TO_CANONICAL: 'true' })).toBeNull();
    expect(canonicalRedirectUrl(headers({ host: 'old.example.com' }), at('/'), { ...ON, NEXTAUTH_URL: 'not a url' })).toBeNull();
    expect(canonicalRedirectUrl(headers({}), at('/'), ON)).toBeNull();
  });
});
