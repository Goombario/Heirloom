'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LIBRARY_SOURCES_HREF } from '@/app/library/links';

/**
 * New source opens over the Library (#52, #1127): a quick-add dialog on a wider
 * screen, a sheet on a phone. This route keeps old links and the `s` shortcut working,
 * including a repository's "Add a source here" link (#1154).
 */
export default function NewSourcePage() {
    return (
        <Suspense fallback={null}>
            <Redirect />
        </Suspense>
    );
}

// useSearchParams needs a Suspense boundary in the static export.
function Redirect() {
    const router = useRouter();
    const repository = useSearchParams().get('repository');
    useEffect(() => {
        router.replace(`${LIBRARY_SOURCES_HREF}&new=1${repository ? `&repository=${encodeURIComponent(repository)}` : ''}`);
    }, [router, repository]);
    return null;
}
