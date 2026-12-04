import { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      /** DB Users.Id, seeded from the JWT at sign-in (#12). A distinct field from
       *  NextAuth's string `id` (the provider's account id). Optional: tokens minted
       *  before #12 lack it, so readers fall back to /api/users/me. */
      dbUserId?: number;
      /** The sign-in method (ADR 0061): provider, e.g. 'google'. */
      authProvider: string;
      /** The provider's stable id for the account. */
      authSubject: string;
      locale?: string;
    } & DefaultSession['user'];
  }

  interface User {
    locale?: string;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    /** The sign-in method (ADR 0061): provider and its stable account id. */
    authProvider?: string;
    authSubject?: string;
    /** Tokens minted before ADR 0061: the Google account id. Read by tokenSignIn only. */
    googleId?: string;
    locale?: string;
    /** DB Users.Id, resolved + cached at sign-in so the client can seed the
     *  active owner without an /api/users/me round-trip (#12). */
    userId?: number;
    /** Set when pending shares (#1228) for this verified address couldn't be
     *  applied at sign-in; later requests retry until it works. */
    pendingSharesRetry?: boolean;
  }
}
