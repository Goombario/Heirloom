'use client';

import { prefetchSource } from '@/app/library/sourceCache';
import { createContext, useContext, type ComponentProps } from 'react';
import GuardedLink from '@/app/components/GuardedLink';
import { intentProps } from '@/app/components/intent';
import { prefetchPerson } from '@/app/people/view/personCache';
import { prefetchFamily } from '@/app/families/view/familyCache';

/** The tree the open viewer shows, which keys the warmed page's cache (MediaLightbox provides it). */
export const LightboxTreeContext = createContext<number | null>(null);

type LightboxLinkProps = Omit<ComponentProps<typeof GuardedLink>, 'href'> & {
    href: string;
    /** The record the link opens, warmed on hover, focus or touch. */
    warm?: { person: number } | { family: number } | { source: number };
};

/**
 * A link out of the photo viewer to a record page. A client navigation, not a plain
 * anchor: a plain one reloaded the whole app, which dropped every cached page and,
 * in the local build, reopened the database. The viewer closes itself once the
 * address changes (MediaLightbox), so the next page is not left under it.
 */
export function LightboxLink({ href, warm, onMouseEnter, onMouseLeave, onFocus, onTouchStart, ...rest }: LightboxLinkProps) {
    const treeId = useContext(LightboxTreeContext);
    const intent = warm
        ? intentProps(() => {
            if ('person' in warm) prefetchPerson(warm.person, treeId);
            else if ('family' in warm) prefetchFamily(warm.family, treeId);
            else prefetchSource(warm.source, treeId);
        })
        : null;
    return (
        <GuardedLink
            {...rest}
            href={href}
            onMouseEnter={(e) => { intent?.onMouseEnter(); onMouseEnter?.(e); }}
            onMouseLeave={(e) => { intent?.onMouseLeave(); onMouseLeave?.(e); }}
            onFocus={(e) => { intent?.onFocus(); onFocus?.(e); }}
            onTouchStart={(e) => { intent?.onTouchStart(); onTouchStart?.(e); }}
        />
    );
}
