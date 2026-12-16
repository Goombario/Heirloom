import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/db/queries/members', () => ({ getFirstMemberRequestAsker: vi.fn() }));

import { getFirstMemberRequestAsker } from '@/lib/db/queries/members';
import {
    buildNotifyRequest, firstName, formatFor, notifyMemberRequest, notifyTarget, requestMessage,
} from '@/lib/services/admin-notify';

/** The admin webhook for member requests (#498): off by default, one short message, never throws. */
describe('admin notify webhook (#498)', () => {
    const fetchMock = vi.fn();
    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 200 }));
        vi.mocked(getFirstMemberRequestAsker).mockReset().mockResolvedValue({ name: 'Ellen Hale' });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('is off without a URL, on desktop, and for a non-https URL', () => {
        expect(notifyTarget({})).toBeNull();
        expect(notifyTarget({ ADMIN_NOTIFY_URL: 'https://ntfy.sh/x', DESKTOP_MODE: 'true' })).toBeNull();
        expect(notifyTarget({ ADMIN_NOTIFY_URL: 'http://example.com/hook' })).toBeNull();
        expect(notifyTarget({ ADMIN_NOTIFY_URL: 'not a url' })).toBeNull();
        expect(notifyTarget({ ADMIN_NOTIFY_URL: 'http://localhost:8080/hook' })?.format).toBe('json');
    });

    it('tells the format from the URL, and ADMIN_NOTIFY_FORMAT overrides it', () => {
        expect(formatFor(new URL('https://ntfy.sh/heirloom-x9'))).toBe('ntfy');
        expect(formatFor(new URL('https://discord.com/api/webhooks/1/abc'))).toBe('discord');
        expect(formatFor(new URL('https://discordapp.com/api/webhooks/1/abc'))).toBe('discord');
        expect(formatFor(new URL('https://hooks.slack.com/services/T/B/x'))).toBe('slack');
        expect(formatFor(new URL('https://ha.example.com/api/webhook/x'))).toBe('json');
        expect(notifyTarget({ ADMIN_NOTIFY_URL: 'https://push.example.com/heirloom', ADMIN_NOTIFY_FORMAT: 'NTFY' })?.format).toBe('ntfy');
        expect(notifyTarget({ ADMIN_NOTIFY_URL: 'https://ntfy.sh/x', ADMIN_NOTIFY_FORMAT: 'nonsense' })?.format).toBe('ntfy');
    });

    it('says only the first name', () => {
        expect(firstName('  Ellen   Hale ')).toBe('Ellen');
        expect(firstName(null)).toBeNull();
        expect(requestMessage('Ellen')).toBe('1 new request from Ellen on Heirloom');
        expect(requestMessage(null)).toBe('1 new request from a member on Heirloom');
    });

    it('builds each format, keeping the name out of headers and mentions inert', () => {
        const link = 'https://heirloom.example.com/members';
        const ntfy = buildNotifyRequest('ntfy', 'msg from Алла', link);
        expect(ntfy.body).toBe('msg from Алла');
        expect(ntfy.headers).toMatchObject({ Title: 'Heirloom', Click: link });
        expect(Object.values(ntfy.headers).every((v) => /^[\x20-\x7e]*$/.test(v))).toBe(true);
        expect(JSON.parse(buildNotifyRequest('discord', '@everyone', link).body)).toEqual({ content: `@everyone\n${link}`, allowed_mentions: { parse: [] } });
        expect(JSON.parse(buildNotifyRequest('slack', 'a <b> & c', link).body).text).toBe(`a &lt;b&gt; &amp; c\n<${link}|Open the Admin page>`);
        expect(JSON.parse(buildNotifyRequest('json', 'm', null).body)).toEqual({ event: 'member_request', message: 'm', url: null });
    });

    it('posts once for a new request, with the Admin link', async () => {
        await notifyMemberRequest(7, { ADMIN_NOTIFY_URL: 'https://ntfy.sh/heirloom-x9', NEXTAUTH_URL: 'https://heirloom.example.com' });
        expect(getFirstMemberRequestAsker).toHaveBeenCalledWith(7);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
        expect(url.toString()).toBe('https://ntfy.sh/heirloom-x9');
        expect(init.body).toBe('1 new request from Ellen on Heirloom');
        expect((init.headers as Record<string, string>).Click).toBe('https://heirloom.example.com/members');
    });

    it('sends nothing when unset or when the share is not a new request', async () => {
        await notifyMemberRequest(7, {});
        expect(getFirstMemberRequestAsker).not.toHaveBeenCalled();
        vi.mocked(getFirstMemberRequestAsker).mockResolvedValue(null);
        await notifyMemberRequest(7, { ADMIN_NOTIFY_URL: 'https://ntfy.sh/x' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('never throws when the database or the endpoint fails', async () => {
        fetchMock.mockRejectedValue(new Error('timeout'));
        await expect(notifyMemberRequest(7, { ADMIN_NOTIFY_URL: 'https://ntfy.sh/x' })).resolves.toBeUndefined();
        fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
        await expect(notifyMemberRequest(7, { ADMIN_NOTIFY_URL: 'https://ntfy.sh/x' })).resolves.toBeUndefined();
        vi.mocked(getFirstMemberRequestAsker).mockRejectedValue(new Error('db down'));
        await expect(notifyMemberRequest(7, { ADMIN_NOTIFY_URL: 'https://ntfy.sh/x' })).resolves.toBeUndefined();
    });
});
