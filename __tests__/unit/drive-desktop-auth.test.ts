import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Desktop Google sign-in (#6): system browser + 127.0.0.1 loopback + PKCE.
// The Rust listener and the opener are mocked; the module is re-imported per
// test because it keeps its tokens in module state.

vi.mock('@/lib/data/drive/config', () => ({
  DRIVE_DESKTOP_CLIENT_ID: 'desk-id',
  DRIVE_DESKTOP_CLIENT_SECRET: 'desk-secret',
  DRIVE_SCOPE: 'https://www.googleapis.com/auth/drive.file',
}));

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args?: unknown) => invoke(cmd, args) }));
const openInSystemBrowser = vi.fn((_url: string) => Promise.resolve());
vi.mock('@/lib/desktop', () => ({ openInSystemBrowser: (url: string) => openInSystemBrowser(url) }));

type Mod = typeof import('@/lib/data/drive/desktop-auth');

function tokenResponse(body: Record<string, unknown>, ok = true) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: ok ? 200 : 400 }));
}

/** Answers `browser_sign_in_wait` with the state from the opened page. */
function browserReturns(code: string | Error) {
  invoke.mockImplementation((cmd: string, args?: { expectedState?: string }) => {
    if (cmd === 'browser_sign_in_listen') return Promise.resolve(53127);
    if (cmd === 'browser_sign_in_wait') {
      const opened = new URL(openInSystemBrowser.mock.calls.at(-1)![0]);
      expect(args?.expectedState).toBe(opened.searchParams.get('state'));
      return code instanceof Error ? Promise.reject(code.message) : Promise.resolve(code);
    }
    return Promise.resolve();
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
let mod: Mod;

beforeEach(async () => {
  vi.resetModules();
  invoke.mockReset();
  openInSystemBrowser.mockClear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  mod = await import('@/lib/data/drive/desktop-auth');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function formOf(call: unknown[]): URLSearchParams {
  return new URLSearchParams((call[1] as RequestInit).body as string);
}

describe('desktop Drive sign-in', () => {
  it('signs in through the browser and trades the code with PKCE', async () => {
    browserReturns('the-code');
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at1', expires_in: 3600, refresh_token: 'rt1' }));

    await expect(mod.getDesktopToken(true)).resolves.toBe('at1');

    const opened = new URL(openInSystemBrowser.mock.calls[0][0]);
    expect(opened.origin + opened.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(opened.searchParams.get('client_id')).toBe('desk-id');
    expect(opened.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:53127');
    expect(opened.searchParams.get('code_challenge_method')).toBe('S256');

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    const form = formOf(fetchMock.mock.calls[0]);
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code')).toBe('the-code');
    expect(form.get('client_secret')).toBe('desk-secret');
    expect(form.get('redirect_uri')).toBe('http://127.0.0.1:53127');
    // The verifier sent to Google hashes to the challenge in the opened page.
    expect(await mod.pkceChallenge(form.get('code_verifier')!)).toBe(opened.searchParams.get('code_challenge'));
    expect(mod.isWaitingForBrowser()).toBe(false);
  });

  it('reports waiting while the browser is open, and can reopen the page', async () => {
    let finish: (code: string) => void = () => {};
    invoke.mockImplementation((cmd: string) => {
      if (cmd === 'browser_sign_in_listen') return Promise.resolve(1);
      if (cmd === 'browser_sign_in_wait') return new Promise((r) => { finish = r; });
      return Promise.resolve();
    });
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at1' }));
    const seen: boolean[] = [];
    mod.subscribeSignIn(() => seen.push(mod.isWaitingForBrowser()));

    const pending = mod.getDesktopToken(true);
    await vi.waitFor(() => expect(mod.isWaitingForBrowser()).toBe(true));
    await mod.reopenSignInPage();
    expect(openInSystemBrowser).toHaveBeenCalledTimes(2);
    finish('c');
    await pending;
    expect(seen).toEqual([true, false]);
  });

  it('reuses the token, then renews it silently with the refresh token', async () => {
    browserReturns('c');
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at1', expires_in: 3600, refresh_token: 'rt1' }));
    await mod.getDesktopToken(true);

    await expect(mod.getDesktopToken(false)).resolves.toBe('at1');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 3600 * 1000);
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at2', expires_in: 3600 }));
    await expect(mod.getDesktopToken(false)).resolves.toBe('at2');
    const form = formOf(fetchMock.mock.calls[1]);
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe('rt1');
    expect(openInSystemBrowser).toHaveBeenCalledTimes(1);
  });

  it('goes back to the browser when the refresh token is refused', async () => {
    browserReturns('c');
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at1', expires_in: 1, refresh_token: 'rt1' }));
    await mod.getDesktopToken(true);

    fetchMock
      .mockReturnValueOnce(tokenResponse({ error: 'invalid_grant' }, false))
      .mockReturnValueOnce(tokenResponse({ access_token: 'at3' }));
    await expect(mod.getDesktopToken(false)).resolves.toBe('at3');
    expect(openInSystemBrowser).toHaveBeenCalledTimes(2);
  });

  it('shares one sign-in between callers', async () => {
    browserReturns('c');
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at1' }));
    const [a, b] = await Promise.all([mod.getDesktopToken(false), mod.getDesktopToken(false)]);
    expect([a, b]).toEqual(['at1', 'at1']);
    expect(openInSystemBrowser).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['cancelled', 'cancelled'],
    ['timed_out', 'timed_out'],
    ['refused:access_denied', 'refused'],
    ['connection reset', 'failed'],
  ])('turns a listener %s into a %s failure and closes the port', async (raw, reason) => {
    browserReturns(new Error(raw));
    const err = await mod.getDesktopToken(true).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(mod.DesktopSignInError);
    expect((err as InstanceType<Mod['DesktopSignInError']>).reason).toBe(reason);
    expect(invoke).toHaveBeenCalledWith('browser_sign_in_cancel', undefined);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mod.isWaitingForBrowser()).toBe(false);
  });

  it('fails when Google refuses the code', async () => {
    browserReturns('c');
    fetchMock.mockReturnValueOnce(tokenResponse({ error: 'invalid_grant' }, false));
    const err = await mod.getDesktopToken(true).catch((e: unknown) => e);
    expect((err as InstanceType<Mod['DesktopSignInError']>).reason).toBe('failed');
  });

  it('sends the translated pages to the listener', async () => {
    browserReturns('c');
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at1' }));
    const pages = { lang: 'fr', okTitle: 'a', okBody: 'b', failTitle: 'c', failBody: 'd' };
    mod.setSignInPages(pages);
    await mod.getDesktopToken(true);
    const wait = invoke.mock.calls.find(([cmd]) => cmd === 'browser_sign_in_wait')!;
    expect(wait[1]).toMatchObject({ pages, timeoutSecs: mod.SIGN_IN_TIMEOUT_SECS });
  });

  it('revokes the grant and forgets the tokens on sign-out', async () => {
    browserReturns('c');
    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at1', refresh_token: 'rt1' }));
    await mod.getDesktopToken(true);

    fetchMock.mockReturnValueOnce(Promise.resolve(new Response('', { status: 200 })));
    await mod.signOutDesktop();
    expect(fetchMock.mock.calls[1][0]).toBe('https://oauth2.googleapis.com/revoke');
    expect(formOf(fetchMock.mock.calls[1]).get('token')).toBe('rt1');

    fetchMock.mockReturnValueOnce(tokenResponse({ access_token: 'at9' }));
    await expect(mod.getDesktopToken(false)).resolves.toBe('at9');
    expect(openInSystemBrowser).toHaveBeenCalledTimes(2);
  });
});
