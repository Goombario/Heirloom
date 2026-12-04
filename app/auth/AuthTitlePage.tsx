'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { PageShell } from '@/app/components/ui';

/**
 * The sign-in and auth error pages (#1129): a title page like the first page of a printed
 * family history. An italic "A family history", the title in serif, a short copper rule,
 * then one sentence. The pocket-watch drawing sits cut off at the left edge behind it.
 * The action and a small fine-print line sit at the bottom.
 *
 * Phone first. From the lg breakpoint (#76, mockup F1/F2) the title moves into an ink
 * navy hero on the left with the family's line under it and the colophon at its foot,
 * and the action sits in a white panel on the parchment with its own heading. One set
 * of elements serves both: the hero and the panel are `display: contents` on a phone,
 * so their children fall into the single column in the order below.
 */
export function AuthTitlePage({ title, small = false, body, panelTitle, panelBody, error, action, fine, colophon }: {
    title: ReactNode;
    /** The error page's two-line title is set smaller than the name. */
    small?: boolean;
    /** The sentence under the title on a phone. */
    body: ReactNode;
    /** The panel's heading on a wide screen, such as "Sign in". */
    panelTitle?: ReactNode;
    /** The panel's sentence on a wide screen, under its heading. */
    panelBody?: ReactNode;
    /** A plain-words problem with an orange edge, under the sentence. */
    error?: ReactNode;
    action: ReactNode;
    fine?: ReactNode;
    /** The muted version, source and licence line at the very bottom (#1256). */
    colophon?: ReactNode;
}) {
    const t = useTranslations('auth');
    return (
        <PageShell variant="workspace" className="!bg-card lg:!bg-surface relative overflow-hidden flex flex-col !min-h-dvh">
            <div className="relative flex-1 flex flex-col w-full max-w-[440px] mx-auto px-7 pt-[var(--sat)] pb-[calc(28px+env(safe-area-inset-bottom,0px))] lg:max-w-none lg:mx-0 lg:p-0 lg:flex-row">
                <div className="auth-hero contents lg:relative lg:overflow-hidden lg:flex lg:flex-col lg:w-[540px] lg:shrink-0 lg:px-16 lg:pt-14 lg:pb-10">
                    {/* Anchored to the column, so on a wide screen the drawing still sits
                        just behind the words; on a phone the column is the screen. */}
                    <span className="auth-watch" aria-hidden="true" />
                    <div className={`relative mt-auto pt-10 flex flex-col ${error ? '' : 'pb-10'} lg:my-auto lg:p-0`}>
                        <span className="auth-eyebrow serif italic text-md text-text-muted lg:text-lg">{t('eyebrow')}</span>
                        <h1 className={small ? 'auth-title auth-title-sm mt-1.5 lg:mt-2' : 'auth-title mt-1.5 lg:mt-2'}>{title}</h1>
                        <span className="auth-rule block w-14 h-0.5 bg-primary mt-[22px] mb-[18px] lg:w-16 lg:mt-[26px] lg:mb-5" aria-hidden="true" />
                        <p className="m-0 max-w-[30ch] serif text-lg leading-normal text-text-secondary lg:hidden">{body}</p>
                        <p className="auth-tagline hidden lg:block m-0 max-w-[24ch] serif text-xl leading-normal">{t('tagline')}</p>
                    </div>
                    {colophon && <p className="auth-colophon relative order-last m-0 mt-5 text-meta text-text-muted lg:order-none lg:mt-0">{colophon}</p>}
                </div>
                <div className="contents lg:flex lg:flex-1 lg:items-center lg:justify-center lg:p-10">
                    <div className="contents lg:block lg:w-[420px] lg:bg-card lg:border lg:border-border lg:rounded-2xl lg:px-9 lg:pt-9 lg:pb-[30px] lg:shadow-card">
                        {panelTitle && <h2 className="title hidden lg:block">{panelTitle}</h2>}
                        {panelBody && <p className="hidden lg:block m-0 mt-2 mb-6 text-md text-text-secondary">{panelBody}</p>}
                        {error && (
                            <p role="alert" className="relative m-0 mt-3.5 mb-10 border-l-[3px] border-warning-edge py-0.5 pl-3 text-sm text-text-secondary [&_b]:text-warning-text lg:mt-0 lg:mb-[18px]">
                                {error}
                            </p>
                        )}
                        <div className="relative mt-auto lg:mt-0">{action}</div>
                        {fine && <p className="relative m-0 mt-3.5 text-meta text-text-muted lg:mt-4">{fine}</p>}
                    </div>
                </div>
            </div>
        </PageShell>
    );
}
