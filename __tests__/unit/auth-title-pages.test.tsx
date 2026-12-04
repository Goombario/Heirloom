/** @vitest-environment happy-dom */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';

const h = vi.hoisted(() => ({ params: new URLSearchParams(), push: vi.fn(), signIn: vi.fn() }));

vi.mock('next-intl', () => {
    const all = en as unknown as Record<string, Record<string, string>>;
    return {
        useTranslations: (ns = 'auth') => {
            const auth = all[ns];
            const fill = (s: string, values?: Record<string, unknown>) =>
                s.replace(/\{(\w+)\}/g, (_m, k: string) => String(values?.[k] ?? ''));
            const t = (key: string, values?: Record<string, string>) => fill(auth[key] ?? key, values);
            // Enough of t.rich for the <b> tag the error lines use.
            t.rich = (key: string, tags: { b: (chunks: string) => unknown } & Record<string, unknown>) => {
                const text = fill(auth[key] ?? key, tags);
                const m = /^<b>(.*)<\/b>(.*)$/.exec(text);
                return m ? [tags.b(m[1]), m[2]] : text;
            };
            return t;
        },
    };
});
vi.mock('next/navigation', () => ({ useSearchParams: () => h.params, useRouter: () => ({ push: h.push }) }));
vi.mock('next-auth/react', () => ({ signIn: h.signIn }));
vi.mock('@/app/hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));

import SignInClient from '@/app/auth/signin/SignInClient';
import type { SignInButton } from '@/lib/auth/providers';
import AuthErrorPage from '@/app/auth/error/page';

const GOOGLE_ONLY: SignInButton[] = [{ id: 'google' }];
const SignInPage = ({ buttons = GOOGLE_ONLY }: { buttons?: SignInButton[] }) => <SignInClient buttons={buttons} />;

describe('sign-in title page (#1129)', () => {
    beforeEach(() => { h.params = new URLSearchParams(); vi.clearAllMocks(); });

    it('reads like a title page and signs in with Google to the callback', () => {
        h.params = new URLSearchParams('callbackUrl=/people');
        render(<SignInPage />);
        expect(screen.getByRole('heading', { level: 1, name: 'Heirloom' })).toBeInTheDocument();
        expect(screen.getByText('A family history')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
        expect(h.signIn).toHaveBeenCalledWith('google', { callbackUrl: '/people' });
    });

    it('says an error in plain words under the sentence', () => {
        h.params = new URLSearchParams('error=OAuthAccountNotLinked');
        render(<SignInPage />);
        expect(screen.getByRole('alert')).toHaveTextContent('That account is already set up another way. Sign in the way you did the first time.');
    });

    it('ends with the version and licence, and the source once SOURCE_URL is set (#1256)', () => {
        vi.stubEnv('NEXT_PUBLIC_APP_VERSION', '0.22.1');
        vi.stubEnv('NEXT_PUBLIC_SOURCE_URL', '');
        const { unmount } = render(<SignInPage />);
        expect(screen.getByText('Heirloom v0.22.1')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'AGPL-3.0' })).toHaveAttribute('href', '/licenses/agpl-3.0.txt');
        expect(screen.queryByRole('link', { name: 'Source code' })).not.toBeInTheDocument();
        unmount();
        vi.stubEnv('NEXT_PUBLIC_SOURCE_URL', 'https://example.org/fork');
        render(<SignInPage />);
        expect(screen.getByRole('link', { name: 'Source code' })).toHaveAttribute('href', 'https://example.org/fork');
        vi.unstubAllEnvs();
    });

    it('falls back to a general line for an unknown code', () => {
        h.params = new URLSearchParams('error=Whatever');
        const { unmount } = render(<SignInPage />);
        expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong.');
        unmount();
        // An inherited object key is not an error code either.
        h.params = new URLSearchParams('error=constructor');
        render(<SignInPage />);
        expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong.');
    });

    it('the error page explains and offers Try again', () => {
        h.params = new URLSearchParams('error=Verification');
        render(<AuthErrorPage />);
        expect(screen.getByRole('heading', { level: 1, name: 'Couldn’t sign you in' })).toBeInTheDocument();
        // The sentence under the title on a phone, and the panel's on a wide screen.
        expect(screen.getAllByText(/sign-in link has expired/).length).toBeGreaterThan(0);
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(h.push).toHaveBeenCalledWith('/auth/signin');
    });
});

describe('sign-in buttons for each provider set up (#76, mockup F1/F2)', () => {
    beforeEach(() => { h.params = new URLSearchParams(); vi.clearAllMocks(); });

    it('shows Google, Microsoft and the organization in that order, and signs in with each', () => {
        h.params = new URLSearchParams('callbackUrl=/tree');
        render(<SignInPage buttons={[{ id: 'google' }, { id: 'microsoft-entra-id' }, { id: 'oidc', name: 'Northfield Archives' }]} />);
        const names = screen.getAllByRole('button').map((b) => b.textContent);
        expect(names).toEqual(['Sign in with Google', 'Sign in with Microsoft', 'Sign in with Northfield Archives']);
        fireEvent.click(screen.getByRole('button', { name: 'Sign in with Microsoft' }));
        expect(h.signIn).toHaveBeenCalledWith('microsoft-entra-id', { callbackUrl: '/tree' });
        fireEvent.click(screen.getByRole('button', { name: 'Sign in with Northfield Archives' }));
        expect(h.signIn).toHaveBeenCalledWith('oidc', { callbackUrl: '/tree' });
        expect(screen.getByText(/Only the ways this site has set up are shown/)).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: 'Sign in' })).toBeInTheDocument();
    });

    it('shows only the providers set up, and names the organization generically without a name', () => {
        render(<SignInPage buttons={[{ id: 'oidc' }]} />);
        expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Sign in with your organization']);
        expect(screen.queryByText(/Only the ways/)).not.toBeInTheDocument();
    });

    it('says which account isn’t on the list after a refused sign-in', () => {
        h.params = new URLSearchParams('error=AccessDenied&provider=microsoft-entra-id');
        render(<SignInPage buttons={[{ id: 'microsoft-entra-id' }]} />);
        expect(screen.getByRole('alert')).toHaveTextContent('That Microsoft account isn’t on this site’s list.');
    });

    it('names the organization, and reads a provider the site doesn’t offer as none', () => {
        h.params = new URLSearchParams('error=AccessDenied&provider=oidc');
        const { unmount } = render(<SignInPage buttons={[{ id: 'oidc', name: 'Northfield Archives' }]} />);
        expect(screen.getByRole('alert')).toHaveTextContent('That Northfield Archives account isn’t on this site’s list.');
        unmount();
        h.params = new URLSearchParams('error=AccessDenied&provider=google');
        render(<SignInPage buttons={[{ id: 'microsoft-entra-id' }]} />);
        expect(screen.getByRole('alert')).toHaveTextContent(/^That account isn’t on this site’s list\./);
    });

    it('says the site isn’t set up when no provider is', () => {
        render(<SignInPage buttons={[]} />);
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.getByRole('alert')).toHaveTextContent('This site isn’t set up for signing in yet.');
    });
});
