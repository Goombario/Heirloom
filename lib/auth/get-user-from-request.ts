import { auth } from '@/lib/auth/auth';
import { getUserSummaryBySignIn, insertUser, type SignInIdentity } from '@/lib/db/queries/users';
import { debugLog } from '@/lib/logger';
import { hasPlaceholderAuthSecret } from '@/lib/config-guard';
import { hasActiveMembership } from './membership';
import { resolveOrCreateUser } from './provision';
import { AccessError } from '@/lib/data/errors';

export interface AuthenticatedUser {
  id: number;
  email: string;
  name: string | null;
}

interface SessionUser {
  email?: string | null;
  name?: string | null;
  image?: string | null;
  authProvider?: string;
  authSubject?: string;
}

/** The desktop build's one built-in user (ADR 0061: provider 'local'). */
const DESKTOP_SIGN_IN: SignInIdentity = { provider: 'local', subject: 'desktop-local' };

export function isDesktopMode(): boolean {
  return process.env.DESKTOP_MODE === 'true';
}

let desktopUserCache: AuthenticatedUser | null = null;

async function getDesktopUser(): Promise<AuthenticatedUser> {
  if (desktopUserCache) return desktopUserCache;

  const email = 'local@desktop';

  let dbUser = await getUserSummaryBySignIn(DESKTOP_SIGN_IN);

  if (!dbUser) {
    dbUser = await insertUser({ email, name: 'Local User', image: null, signIn: DESKTOP_SIGN_IN });
    debugLog('[Auth] Created desktop local user');
  }

  desktopUserCache = {
    id: dbUser.Id,
    email: dbUser.Email,
    name: dbUser.Name,
  };

  return desktopUserCache;
}

/**
 * Extract authenticated user from the current request.
 * Returns user object or null if not authenticated.
 * Use this in API routes to check authentication and get user context.
 *
 * In desktop mode (DESKTOP_MODE=true), returns a local user without requiring
 * sign-in. All other callers go through the standard NextAuth session.
 *
 * This function also ensures the user exists in the database,
 * creating a new record if this is their first API call after sign-in.
 */
export async function getUserFromRequest(): Promise<AuthenticatedUser | null> {
  if (isDesktopMode()) {
    try {
      return await getDesktopUser();
    } catch (err) {
      console.error('[Auth] Desktop user lookup failed:', err);
      return null;
    }
  }

  // The proxy refuses these requests already; this covers the paths its matcher skips.
  if (hasPlaceholderAuthSecret()) return null;

  const session = await auth();

  if (!session?.user?.email) {
    return null;
  }

  const { authProvider, authSubject } = session.user as SessionUser;

  if (!authProvider || !authSubject) {
    return null;
  }
  const signIn: SignInIdentity = { provider: authProvider, subject: authSubject };

  // Fast path (#12): the DB id was provisioned into the token at sign-in, so no
  // lookup is needed to identify the user. The token is signature-verified by
  // NextAuth, so this id is trustworthy; every data query is still gated by
  // validateTreeAccess, so authorization never relies on it.
  let user: AuthenticatedUser;
  if (typeof session.user.dbUserId === 'number') {
    user = {
      id: session.user.dbUserId,
      email: session.user.email,
      name: session.user.name ?? null,
    };
  } else {
    // Fallback: tokens minted before #12 (or a jwt-provisioning failure) — resolve
    // and provision now, via the same helper the jwt callback uses.
    // The session doesn't carry the provider's verified flag, so this path never links by email:
    // an email-only legacy row makes it throw, and the user is sent to sign in
    // again, where the verified flag is known (#51, L-2).
    const provisioned = await resolveOrCreateUser({
      signIn,
      emailVerified: false,
      email: session.user.email,
      name: session.user.name ?? null,
      image: session.user.image ?? null,
    }).catch((error: unknown) => {
      if (error instanceof AccessError) return null;
      throw error;
    });
    if (!provisioned) return null;
    user = { id: provisioned.id, email: provisioned.email, name: provisioned.name };
  }

  // Membership is re-checked on every request (ADR 0029): a revoked member's
  // 30-day session stops at the next API call. Matched by user, while the
  // session's sign-in method still belongs to that user (ADR 0061).
  if (!(await hasActiveMembership(user.id, signIn))) {
    return null;
  }

  return user;
}
