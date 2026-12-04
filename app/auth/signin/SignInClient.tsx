'use client';

import { signIn } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useDocumentTitle } from '@/app/hooks/useDocumentTitle';
import { AuthTitlePage } from '../AuthTitlePage';
import { LICENSE_HREF, aboutInfo } from '@/lib/about';
import type { SignInButton } from '@/lib/auth/providers';

const LINK = 'text-link underline-offset-2 hover:underline rounded focus-ring';

/**
 * The sign-in page has no menu, so signed-out visitors reach the version, source
 * and licence here (#1256). Sign-in only exists on server builds, so plain links.
 */
function Colophon() {
  const t = useTranslations('about');
  const tPrivacy = useTranslations('privacy');
  const { version, sourceUrl } = aboutInfo();
  const parts = [
    <span key="v">{version ? t('signin_version', { version }) : t('menu_row')}</span>,
    sourceUrl && <a key="s" href={sourceUrl} target="_blank" rel="noopener noreferrer" className={LINK}>{t('source')}</a>,
    <a key="l" href={LICENSE_HREF} target="_blank" rel="noopener" className={LINK}>{t('licence_short')}</a>,
  ].filter(Boolean);
  return (
    <>
      {parts.flatMap((p, i) => (i === 0 ? [p] : [' · ', p]))}
      {/* #170: under the version line, for the Google consent screen's visitors too. */}
      {/* On a wide screen it joins the line, at the foot of the hero (mockup F1). */}
      <span className="block mt-1 lg:inline lg:mt-0">
        <span className="hidden lg:inline" aria-hidden="true">{' · '}</span>
        <a href="/privacy" className={LINK}>{tPrivacy('signin_link')}</a>
      </span>
    </>
  );
}

/** NextAuth's sign-in error codes, each said in plain words (#1129). */
const ERROR_KEYS = {
  OAuthSignin: 'error_oauth_signin',
  OAuthCallback: 'error_oauth_callback',
  OAuthCreateAccount: 'error_oauth_create',
  EmailCreateAccount: 'error_oauth_create',
  Callback: 'error_callback',
  OAuthAccountNotLinked: 'error_account_not_linked',
} as const;

function GoogleMark() {
  return (
    // Google's colours on a white disc, so the mark reads on the ink button and the white one.
    <span className="grid place-items-center w-[26px] h-[26px] rounded-full bg-white shrink-0" aria-hidden="true">
      <svg className="w-5 h-5" viewBox="0 0 24 24">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
      </svg>
    </span>
  );
}

function MicrosoftMark() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

function BuildingMark() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 21h18M5 21V10M19 21V10M9 21v-6M15 21v-6M2 10l10-6 10 6z" />
    </svg>
  );
}

const PILL = 'flex items-center justify-center gap-2.5 w-full h-[52px] rounded-full text-md font-semibold cursor-pointer focus-ring active:scale-[0.98] transition-transform motion-reduce:transition-none';

/**
 * One provider's button. Google keeps its own dark button on a light page and its
 * white one on a dark page (the ink fill and card text swap with the theme);
 * Microsoft and an organization's login are outline pills under it (mockup F1).
 */
function ProviderButton({ button, callbackUrl }: { button: SignInButton; callbackUrl: string }) {
  const t = useTranslations('auth');
  if (button.id === 'google') {
    return (
      <button type="button" onClick={() => signIn('google', { callbackUrl })} className={`${PILL} bg-text text-card`}>
        <GoogleMark />
        {t('sign_in_google')}
      </button>
    );
  }
  const outline = `${PILL} bg-card text-text border border-[color:var(--color-control-border,var(--color-border))] hover:bg-surface-2`;
  if (button.id === 'microsoft-entra-id') {
    return (
      <button type="button" onClick={() => signIn('microsoft-entra-id', { callbackUrl })} className={outline}>
        <MicrosoftMark />
        {t('sign_in_microsoft')}
      </button>
    );
  }
  return (
    <button type="button" onClick={() => signIn('oidc', { callbackUrl })} className={outline}>
      <BuildingMark />
      {button.name ? t('sign_in_oidc', { name: button.name }) : t('sign_in_oidc_default')}
    </button>
  );
}

/**
 * A refused sign-in comes back here with the provider it tried (lib/auth/auth.ts), so
 * the line can say which account isn't on the list (mockup F2). A provider this site
 * doesn't offer is read as none.
 */
function notListedLine(provider: string | null, buttons: SignInButton[], t: ReturnType<typeof useTranslations>) {
  const b = (chunks: ReactNode) => <b>{chunks}</b>;
  const button = buttons.find((x) => x.id === provider);
  if (button?.id === 'google') return t.rich('error_not_listed_google', { b });
  if (button?.id === 'microsoft-entra-id') return t.rich('error_not_listed_microsoft', { b });
  if (button?.id === 'oidc' && button.name) return t.rich('error_not_listed_oidc', { b, name: button.name });
  return t.rich('error_not_listed', { b });
}

function SignInContent({ buttons }: { buttons: SignInButton[] }) {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get('callbackUrl') || '/';
  const error = searchParams.get('error');
  const t = useTranslations('auth');
  const b = (chunks: ReactNode) => <b>{chunks}</b>;

  let errorLine: ReactNode = null;
  if (buttons.length === 0) errorLine = t.rich('error_no_providers', { b });
  else if (error === 'AccessDenied') errorLine = notListedLine(searchParams.get('provider'), buttons, t);
  else if (error) errorLine = t.rich(Object.hasOwn(ERROR_KEYS, error) ? ERROR_KEYS[error as keyof typeof ERROR_KEYS] : 'error_default', { b });

  return (
    <AuthTitlePage
      title={t('app_name')}
      body={t('sign_in_body')}
      panelTitle={t('sign_in_title')}
      panelBody={t('sign_in_sub')}
      error={errorLine}
      action={buttons.length > 0 && (
        <div className="flex flex-col gap-3">
          {buttons.map((button) => <ProviderButton key={button.id} button={button} callbackUrl={callbackUrl} />)}
        </div>
      )}
      fine={buttons.length > 1 ? t('sign_in_fine_choices') : t('sign_in_fine')}
      colophon={<Colophon />}
    />
  );
}

export default function SignInClient({ buttons }: { buttons: SignInButton[] }) {
  const t = useTranslations('auth');
  useDocumentTitle(t('sign_in_title'));
  return (
    <Suspense fallback={<div>{t('loading')}</div>}>
      <SignInContent buttons={buttons} />
    </Suspense>
  );
}
