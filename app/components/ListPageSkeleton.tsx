'use client';

import { useTranslations } from 'next-intl';
import { CoverBand, MobileListHeader, PageShell } from '@/app/components/ui';
import { SkeletonList } from '@/app/components/SkeletonLoader';
import { useActiveTreeName } from '@/app/hooks/useActiveTreeName';

/**
 * The loading shape of a list page (People, Families, Data checks), for the
 * route's Suspense fallback. The fallback shows on the first visit while the
 * page's own code downloads; a `null` fallback left only the nav bar and the
 * background there. It draws the same band and rows the page shows while its
 * data loads, so nothing jumps when the page takes over.
 */
export function ListPageSkeleton({ namespace, tools = false }: {
    namespace: 'people' | 'families' | 'dataChecks';
    /** Tools pages (Data checks) say "Tools" above the title and keep the plain phone header. */
    tools?: boolean;
}) {
    const t = useTranslations(namespace);
    const tNav = useTranslations('nav');
    const treeName = useActiveTreeName();
    const meta = <span className="skeleton inline-block h-3 w-44 rounded-[4px] opacity-40" aria-hidden="true" />;
    return (
        <PageShell
            busy
            {...(tools ? {} : { topBar: <MobileListHeader title={t('title')} />, contentClassName: 'max-md:p-0!' })}
        >
            <div className={tools ? 'mb-4' : 'hidden md:block mb-4'}>
                <CoverBand variant="short" eyebrow={tools ? tNav('tools') : treeName} title={t('title')} meta={meta} />
            </div>
            <div className="md:hidden"><SkeletonList rows={8} /></div>
            <div className="hidden md:block card overflow-hidden">
                <SkeletonList rows={8} />
            </div>
        </PageShell>
    );
}
