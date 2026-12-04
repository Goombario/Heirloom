import type { NextAuthConfig } from 'next-auth';
import Google from 'next-auth/providers/google';
import type { JWT } from 'next-auth/jwt';

/**
 * The sign-in method a token was minted for (ADR 0061). Tokens minted before it
 * carry only `googleId`, which is a Google account; they keep working until they
 * expire. Edge-safe: token fields only.
 */
export function tokenSignIn(token: JWT): { provider: string; subject: string } | null {
  if (token.authProvider && token.authSubject) return { provider: token.authProvider, subject: token.authSubject };
  if (token.googleId) return { provider: 'google', subject: token.googleId };
  return null;
}

export const authConfig = {
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID!,
      clientSecret: process.env.AUTH_GOOGLE_SECRET!,
      authorization: { params: { prompt: 'select_account' } },
    }),
  ],
  pages: {
    signIn: '/auth/signin',
    error: '/auth/error',
  },
  callbacks: {
    // No signIn callback here: who may sign in is a database check (the "Members"
    // table, ADR 0029), so it lives on the Node instance in lib/auth/auth.ts. This
    // config is also imported by the edge proxy, which must stay free of `pg`.
    async jwt({ token, account, profile }) {
      // On first sign-in, store the provider's profile and which sign-in method
      // this is (ADR 0061): the provider and its stable id for the account.
      if (account && profile) {
        token.email = profile.email;
        token.name = profile.name;
        token.picture = profile.picture;
        token.authProvider = account.provider;
        token.authSubject = profile.sub ?? undefined;
        token.sub = profile.sub ?? undefined;
        token.locale = (profile as { locale?: string }).locale;
      }
      // Token values persist automatically on subsequent calls
      return token;
    },
    async session({ session, token }) {
      // Pass all info to session. Reading token fields only — no DB — so this
      // stays safe to run in the edge middleware.
      const signIn = tokenSignIn(token);
      if (session.user && signIn) {
        session.user.email = token.email as string;
        session.user.name = token.name as string;
        session.user.image = token.picture as string;
        session.user.authProvider = signIn.provider;
        session.user.authSubject = signIn.subject;
        session.user.locale = token.locale as string | undefined;
        // DB id seeded at sign-in by the Node jwt callback (#12); absent on
        // tokens minted before that change, so it stays optional.
        if (typeof token.userId === 'number') {
          session.user.dbUserId = token.userId;
        }
      }
      return session;
    },
    async authorized({ auth, request: { nextUrl } }) {
      // Only "is there a session". A revoked member's session still passes here,
      // and every API call refuses it on the Node path (getUserFromRequest).
      const isLoggedIn = !!auth?.user;
      const isOnDashboard = nextUrl.pathname.startsWith('/dashboard');

      if (isOnDashboard) {
        if (isLoggedIn) return true;
        return false; // Redirect unauthenticated users to sign-in page
      } else if (isLoggedIn) {
        return true;
      }
      return true;
    },
  },
  session: {
    strategy: 'jwt' as const,
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  secret: process.env.AUTH_SECRET,
  trustHost: true,
} satisfies NextAuthConfig;
