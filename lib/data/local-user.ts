import { getUserSummaryBySignIn, insertUser, type SignInIdentity } from '@/lib/db/queries/users';

/** The static build's one built-in user (ADR 0061: provider 'local'). */
const LOCAL_SIGN_IN: SignInIdentity = { provider: 'local', subject: 'local-web' };
const LOCAL_EMAIL = 'local@web';

// Memoize the in-flight promise (not just the id) so concurrent first calls
// share one lookup-or-insert and can't double-insert against the unique sign-in method.
// Same idiom as dbPromise in connection.pglite.ts and clientPromise in data/index.ts.
let cachedIdPromise: Promise<number> | null = null;

async function resolveLocalUserId(): Promise<number> {
  const existing = await getUserSummaryBySignIn(LOCAL_SIGN_IN);
  if (existing) {
    return existing.Id;
  }

  try {
    const inserted = await insertUser({
      email: LOCAL_EMAIL,
      name: 'Local User',
      image: null,
      signIn: LOCAL_SIGN_IN,
    });
    return inserted.Id;
  } catch (err) {
    // Two tabs opened on a first visit can both find no user and both insert;
    // the memoized promise only covers one tab. The loser reads the winner's row.
    if ((err as { code?: unknown }).code !== '23505') throw err;
    const winner = await getUserSummaryBySignIn(LOCAL_SIGN_IN);
    if (!winner) throw err;
    return winner.Id;
  }
}

/**
 * Ensure the single implicit local user exists and return its id. The static
 * build has no auth, so all data is owned by this one user. Mirrors the
 * desktop-user seeding pattern in get-user-from-request.ts.
 */
export function ensureLocalUser(): Promise<number> {
  if (!cachedIdPromise) {
    cachedIdPromise = resolveLocalUserId().catch((err) => {
      // Allow a retry on failure rather than caching a rejected promise.
      cachedIdPromise = null;
      throw err;
    });
  }
  return cachedIdPromise;
}

/** TEST ONLY: clear the cached id between tests. */
export function __resetLocalUserCache(): void {
  cachedIdPromise = null;
}
