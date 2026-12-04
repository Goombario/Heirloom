import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Desktop Google sign-in (#6): system browser + 127.0.0.1 loopback + PKCE, with
// the token requests on the Rust side so the refresh token never reaches the
// page (#412). The Rust commands and the opener are mocked; the module is
// re-imported per test because it keeps its access token in module state.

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
type Answer = unknown | Error;

/** What the Rust side answers each token command with, in order. */
const native: Record<string, Answer[]> = {};

function granted(accessToken: string, remembered = true, expiresIn = 3600) {
  return { accessToken, expiresIn, remembered };
}

function answer(cmd: string): Promise<unknown> {
  const next = native[cmd]?.shift();
  if (next === undefined) return Promise.resolve(cmd === 'drive_token_forget' ? false : undefined);
  return next instanceof Error ? Promise.reject(next.message) : Promise.resolve(next);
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
    if (cmd.startsWith('drive_token_')) return answer(cmd);
    return Promise.resolve();
  });
}

function callsOf(cmd: string) {
  return invoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args as Record<string, unknown>);
}

let fetchMock: ReturnType<typeof vi.fn>;
let mod: Mod;

beforeEach(async () => {
  vi.resetModules();
  invoke.mockReset();
  openInSystemBrowser.mockClear();
  for (const k of Object.keys(native)) delete native[k];
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  mod = await import('@/lib/data/drive/desktop-auth');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('desktop Drive sign-in', () => {
  it('signs in through the browser and has the Rust side trade the code with PKCE', async () => {
    browserReturns('the-code');
    native.drive_token_exchange = [granted('at1')];

    await expect(mod.getDesktopToken(true)).resolves.toBe('at1');

    const opened = new URL(openInSystemBrowser.mock.calls[0][0]);
    expect(opened.origin + opened.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(opened.searchParams.get('client_id')).toBe('desk-id');
    expect(opened.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:53127');
    expect(opened.searchParams.get('code_challenge_method')).toBe('S256');
    expect(opened.searchParams.get('access_type')).toBe('offline');

    const [exchange] = callsOf('drive_token_exchange');
    expect(exchange).toMatchObject({
      client: { clientId: 'desk-id', clientSecret: 'desk-secret' },
      code: 'the-code',
      redirectUri: 'http://127.0.0.1:53127',
    });
    // The verifier sent on hashes to the challenge in the opened page.
    expect(await mod.pkceChallenge(exchange.codeVerifier as string)).toBe(opened.searchParams.get('code_challenge'));
    // The page itself never calls Google's token endpoint.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mod.isWaitingForBrowser()).toBe(false);
    expect(mod.getRemembered()).toBe(true);
  });

  it('reports waiting while the browser is open, and can reopen the page', async () => {
    let finish: (code: string) => void = () => {};
    invoke.mockImplementation((cmd: string) => {
      if (cmd === 'browser_sign_in_listen') return Promise.resolve(1);
      if (cmd === 'browser_sign_in_wait') return new Promise((r) => { finish = r; });
      if (cmd === 'drive_token_exchange') return Promise.resolve(granted('at1'));
      return Promise.resolve();
    });
    const seen: boolean[] = [];
    mod.subscribeSignIn(() => seen.push(mod.isWaitingForBrowser()));

    const pending = mod.getDesktopToken(true);
    await vi.waitFor(() => expect(mod.isWaitingForBrowser()).toBe(true));
    await mod.reopenSignInPage();
    expect(openInSystemBrowser).toHaveBeenCalledTimes(2);
    finish('c');
    await pending;
    expect(seen.at(0)).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it('reuses the token, then renews it silently on the Rust side', async () => {
    browserReturns('c');
    native.drive_token_exchange = [granted('at1')];
    await mod.getDesktopToken(true);

    await expect(mod.getDesktopToken(false)).resolves.toBe('at1');
    expect(callsOf('drive_token_refresh')).toHaveLength(0);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 3600 * 1000);
    native.drive_token_refresh = [granted('at2')];
    await expect(mod.getDesktopToken(false)).resolves.toBe('at2');
    expect(callsOf('drive_token_refresh')[0]).toEqual({ client: { clientId: 'desk-id', clientSecret: 'desk-secret' } });
    expect(openInSystemBrowser).toHaveBeenCalledTimes(1);
  });

  it('uses a sign-in stored by an earlier run without opening the browser', async () => {
    browserReturns('unused');
    native.drive_token_refresh = [granted('stored-at')];
    await expect(mod.getDesktopToken(false)).resolves.toBe('stored-at');
    expect(openInSystemBrowser).not.toHaveBeenCalled();
  });

  it.each(['refused', 'none'])('goes back to the browser when a refresh answers %s', async (reason) => {
    browserReturns('c');
    native.drive_token_refresh = [new Error(reason)];
    native.drive_token_exchange = [granted('at3')];
    await expect(mod.getDesktopToken(false)).resolves.toBe('at3');
    expect(openInSystemBrowser).toHaveBeenCalledTimes(1);
  });

  it('fails without opening the browser when the refresh cannot reach Google', async () => {
    browserReturns('c');
    native.drive_token_refresh = [new Error('failed:error sending request')];
    const err = await mod.getDesktopToken(false).catch((e: unknown) => e);
    expect((err as InstanceType<Mod['DesktopSignInError']>).reason).toBe('failed');
    expect(openInSystemBrowser).not.toHaveBeenCalled();
  });

  it('knows when this computer has no password store', async () => {
    browserReturns('c');
    native.drive_token_refresh = [new Error('no_store')];
    native.drive_token_exchange = [granted('at1', false)];
    await mod.getDesktopToken(false);
    expect(mod.getRemembered()).toBe(false);
  });

  it('shares one sign-in between callers', async () => {
    browserReturns('c');
    native.drive_token_refresh = [new Error('none')];
    native.drive_token_exchange = [granted('at1')];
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
    expect(callsOf('drive_token_exchange')).toHaveLength(0);
    expect(mod.isWaitingForBrowser()).toBe(false);
  });

  it('fails when Google refuses the code', async () => {
    browserReturns('c');
    native.drive_token_exchange = [new Error('failed:invalid_grant')];
    const err = await mod.getDesktopToken(true).catch((e: unknown) => e);
    expect((err as InstanceType<Mod['DesktopSignInError']>).reason).toBe('failed');
  });

  it('sends the translated pages to the listener', async () => {
    browserReturns('c');
    native.drive_token_exchange = [granted('at1')];
    const pages = { lang: 'fr', okTitle: 'a', okBody: 'b', failTitle: 'c', failBody: 'd' };
    mod.setSignInPages(pages);
    await mod.getDesktopToken(true);
    const wait = invoke.mock.calls.find(([cmd]) => cmd === 'browser_sign_in_wait')!;
    expect(wait[1]).toMatchObject({ pages, timeoutSecs: mod.SIGN_IN_TIMEOUT_SECS });
  });

  it('has the Rust side forget and revoke the sign-in on sign-out', async () => {
    browserReturns('c');
    native.drive_token_exchange = [granted('at1'), granted('at9')];
    await mod.getDesktopToken(true);

    native.drive_token_forget = [true];
    await mod.signOutDesktop();
    expect(callsOf('drive_token_forget')).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();

    native.drive_token_refresh = [new Error('none')];
    await expect(mod.getDesktopToken(false)).resolves.toBe('at9');
    expect(openInSystemBrowser).toHaveBeenCalledTimes(2);
  });

  it('revokes a lone access token itself when there was no refresh token', async () => {
    browserReturns('c');
    native.drive_token_exchange = [granted('at1', false)];
    await mod.getDesktopToken(true);
    native.drive_token_forget = [false];
    fetchMock.mockReturnValueOnce(Promise.resolve(new Response('', { status: 200 })));
    await mod.signOutDesktop();
    expect(fetchMock.mock.calls[0][0]).toBe('https://oauth2.googleapis.com/revoke');
    expect(new URLSearchParams((fetchMock.mock.calls[0][1] as RequestInit).body as string).get('token')).toBe('at1');
  });
});

describe('signing out when the stored sign-in survives (#412)', () => {
  it('throws, so Drive stays connected', async () => {
    browserReturns('c');
    native.drive_token_forget = [new Error('failed:keychain')];
    const err = await mod.signOutDesktop().catch((e: unknown) => e);
    expect((err as InstanceType<Mod['DesktopSignInError']>).reason).toBe('failed');
  });
});

describe('the stored sign-in at launch (#412)', () => {
  it.each([
    [granted('at1'), 'ok'],
    [new Error('refused'), 'refused'],
    [new Error('none'), 'none'],
    [new Error('no_store'), 'none'],
    [new Error('failed:offline'), 'failed'],
  ])('reports %s as %s, never opening the browser', async (reply, result) => {
    browserReturns('c');
    native.drive_token_refresh = [reply];
    await expect(mod.checkStoredSignIn()).resolves.toBe(result);
    expect(openInSystemBrowser).not.toHaveBeenCalled();
  });

  it('runs once per launch', async () => {
    browserReturns('c');
    native.drive_token_refresh = [granted('at1')];
    await mod.checkStoredSignIn();
    await mod.checkStoredSignIn();
    expect(callsOf('drive_token_refresh')).toHaveLength(1);
  });
});
