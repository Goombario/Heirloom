/**
 * Next.js server start hook. Only the hosted Node server does work here:
 * the static build has no server, and the Edge runtime has no file system.
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.BUILD_TARGET === 'static') return;
    if (process.env.NODE_ENV === 'test') return;
    // `next build` can load this too; never touch the database from a build.
    if (process.env.NEXT_PHASE === 'phase-production-build') return;
    // Upgrade (and back up first, #355) before serving anything.
    const { prepareDatabaseAtStart } = await import('@/lib/db/prepare-at-start');
    await prepareDatabaseAtStart();
    const { scheduleOrphanMediaCheck } = await import('@/lib/services/orphan-media-check');
    scheduleOrphanMediaCheck();
}
