import { getFirstMemberRequestAsker } from '@/lib/db/queries/members';

/**
 * Optional ping to admins when a member's share asks for someone to be added (#498).
 * Off unless `ADMIN_NOTIFY_URL` is set. One short message, "1 new request from
 * Ellen on Heirloom", with a link to the Admin page: no address, surname or tree
 * name leaves the server. Sent once per newly asked-for address, after the share
 * is saved; a failure is logged and never reaches the person sharing.
 * SELF_HOSTING.md documents the setting.
 */

export type NotifyFormat = 'ntfy' | 'discord' | 'slack' | 'json';

const FORMATS: readonly NotifyFormat[] = ['ntfy', 'discord', 'slack', 'json'];
const TIMEOUT_MS = 5000;

type Env = Record<string, string | undefined>;

/** Where to send and how, or null when the setting is unset or unusable. */
export function notifyTarget(env: Env = process.env): { url: URL; format: NotifyFormat } | null {
    const raw = env.ADMIN_NOTIFY_URL?.trim();
    if (!raw || env.DESKTOP_MODE === 'true') return null;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        console.warn('[AdminNotify] ADMIN_NOTIFY_URL is not a URL; no notifications are sent');
        return null;
    }
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
        console.warn('[AdminNotify] ADMIN_NOTIFY_URL must use https; no notifications are sent');
        return null;
    }
    const forced = env.ADMIN_NOTIFY_FORMAT?.trim().toLowerCase();
    const format = FORMATS.includes(forced as NotifyFormat) ? forced as NotifyFormat : formatFor(url);
    return { url, format };
}

/** The format a URL implies: ntfy.sh, Discord and Slack webhooks are known; anything else gets JSON. */
export function formatFor(url: URL): NotifyFormat {
    const host = url.hostname.toLowerCase();
    if (host === 'ntfy.sh' || host.endsWith('.ntfy.sh')) return 'ntfy';
    if (/(^|\.)discord(app)?\.com$/.test(host) && url.pathname.startsWith('/api/webhooks/')) return 'discord';
    if (host === 'hooks.slack.com') return 'slack';
    return 'json';
}

/** "Ellen" from "Ellen Hale"; null when there is no name to use. */
export function firstName(name: string | null | undefined): string | null {
    const first = name?.trim().split(/\s+/)[0];
    return first ? first.slice(0, 40) : null;
}

export function requestMessage(name: string | null): string {
    return `1 new request from ${name ?? 'a member'} on Heirloom`;
}

/** The request to send in each format. Header values stay ASCII; the name only goes in the body. */
export function buildNotifyRequest(format: NotifyFormat, message: string, link: string | null): { headers: Record<string, string>; body: string } {
    switch (format) {
        case 'ntfy':
            return {
                headers: { 'Content-Type': 'text/plain; charset=utf-8', Title: 'Heirloom', Tags: 'bust_in_silhouette', ...(link ? { Click: link } : {}) },
                body: message,
            };
        case 'discord':
            // No pings: a name like "@everyone" stays text.
            return {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: link ? `${message}\n${link}` : message, allowed_mentions: { parse: [] } }),
            };
        case 'slack': {
            const text = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            return {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: link ? `${text}\n<${link}|Open the Admin page>` : text }),
            };
        }
        default:
            return {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ event: 'member_request', message, url: link }),
            };
    }
}

/** The Admin page on this site, from the address sign-in uses. */
function adminLink(env: Env): string | null {
    const base = env.AUTH_URL || env.NEXTAUTH_URL;
    if (!base) return null;
    try {
        return new URL('/members', base).toString();
    } catch {
        return null;
    }
}

/**
 * Ping admins if this waiting share is a new request. Never throws: call it without
 * awaiting once the share is saved.
 */
export async function notifyMemberRequest(pendingId: number, env: Env = process.env): Promise<void> {
    try {
        const target = notifyTarget(env);
        if (!target) return;
        const asker = await getFirstMemberRequestAsker(pendingId);
        if (!asker) return;
        const { headers, body } = buildNotifyRequest(target.format, requestMessage(firstName(asker.name)), adminLink(env));
        const res = await fetch(target.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!res.ok) console.warn('[AdminNotify] The notification was refused', { status: res.status });
    } catch (error) {
        console.warn('[AdminNotify] The notification failed', error instanceof Error ? error.message : error);
    }
}
