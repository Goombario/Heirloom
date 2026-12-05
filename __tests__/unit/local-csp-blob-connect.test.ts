import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The local builds show photos as blob: URLs, and a tree image or PDF export
 * inlines each one with html-to-image, which fetch()es it. fetch() is governed
 * by connect-src, so without blob: there every photo is silently replaced by the
 * export's placeholder (#439). img-src blob: alone only covers the on-screen <img>.
 */
function directive(policy: string, name: string): string[] {
  const entry = policy
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));
  return entry ? entry.split(/\s+/).slice(1) : [];
}

const root = process.cwd();

const staticPolicy = (() => {
  const line = readFileSync(join(root, 'public', '_headers'), 'utf8')
    .split('\n')
    .find((l) => l.trim().startsWith('Content-Security-Policy:'));
  return line ? line.slice(line.indexOf(':') + 1) : '';
})();

const tauriPolicy: string = JSON.parse(
  readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'),
).app.security.csp;

describe('local-build CSP lets exports read blob: photos (#439)', () => {
  it.each([
    ['static build (public/_headers)', staticPolicy],
    ['desktop app (tauri.conf.json)', tauriPolicy],
  ])('%s allows blob: in img-src and connect-src', (_label, policy) => {
    expect(policy).not.toBe('');
    expect(directive(policy, 'img-src')).toContain('blob:');
    expect(directive(policy, 'connect-src')).toContain('blob:');
  });
});
