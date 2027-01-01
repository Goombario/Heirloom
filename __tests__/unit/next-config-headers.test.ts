import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadConfig(buildTarget: string) {
  vi.resetModules();
  vi.stubEnv('BUILD_TARGET', buildTarget);
  return (await import('@/next.config')).default;
}

describe('next.config response headers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('asks search engines not to index any page of the hosted build', async () => {
    const config = await loadConfig('');
    const rules = await config.headers!();
    const everyPath = rules.find((rule) => rule.source === '/:path*');
    expect(everyPath?.headers).toContainEqual({ key: 'X-Robots-Tag', value: 'noindex, nofollow' });
  });

  it('sends no headers from the static build, which stays indexable', async () => {
    const config = await loadConfig('static');
    expect(config.headers).toBeUndefined();
  });
});
