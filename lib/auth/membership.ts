import { getClient } from '@/lib/db/connection';
import {
    activateInvitation, getMemberAccess, hasAnyMembers, getMemberByEmail, getMemberByUserId, insertMemberLog, touchMemberSignIn,
} from '@/lib/db/queries/members';
import { getUserSummaryByEmail, getUserSummaryBySignIn, type SignInIdentity } from '@/lib/db/queries/users';
import { getBootstrapEmail, isHostedProduction, normalizeEmail } from './allowed-emails';
import { resolveOrCreateUser } from './provision';

/**
 * Who may sign in to a hosted instance (#656, ADR 0029). Node-only: imported by the
 * Node NextAuth instance and `getUserFromRequest`, never by the edge proxy.
 *
 * Open sign-in (anyone the sign-in provider accepts) survives only outside hosted
 * production, on an instance with no member rows and no AUTH_BOOTSTRAP_EMAIL: the
 * development setup. Everywhere else a person needs an active row.
 */

/** True when an instance with this many rows lets anyone in. */
export function isMembershipOpen(anyMembers: boolean): boolean {
    return !anyMembers && getBootstrapEmail() === null && !isHostedProduction();
}

/**
 * The per-request check `getUserFromRequest` makes, so a revoke takes effect on the
 * next API call whatever the session's age. No cache.
 */
export async function hasActiveMembership(userId: number, signIn: SignInIdentity): Promise<boolean> {
    const access = await getMemberAccess(userId, signIn);
    if (access.status === 'active') return true;
    return access.status === null && isMembershipOpen(access.anyMembers);
}

export interface SignInProfile {
    /** The sign-in method: provider and the provider's stable account id (ADR 0061). */
    signIn: SignInIdentity;
    email: string | null | undefined;
    /** The provider's "this address is verified" flag. An invitation needs it. */
    emailVerified: boolean;
    name: string | null;
    image: string | null;
}

/**
 * The Node `signIn` callback. A sign-in method whose user is bound to a row gets in
 * while that row is active. Otherwise a verified address with an open invitation
 * claims it: the `Users` row is provisioned and the invitation is bound to it and
 * made active. Anything else is refused (NextAuth shows AccessDenied).
 */
export async function admitSignIn(profile: SignInProfile): Promise<boolean> {
    const { signIn } = profile;
    if (!signIn.provider || !signIn.subject) return false;

    const known = await getUserSummaryBySignIn(signIn);
    const bound = known ? await getMemberByUserId(known.Id) : null;
    if (bound) {
        if (bound.Status !== 'active') return false;
        await touchMemberSignIn(bound.Id);
        return true;
    }

    const email = profile.email ? normalizeEmail(profile.email) : '';
    const invitation = email ? await getMemberByEmail(email) : null;
    if (!invitation || invitation.Status !== 'invited') {
        // Nobody listed: open only on an empty development instance.
        return invitation === null && isMembershipOpen(await hasAnyMembers());
    }
    if (!profile.emailVerified) return false;

    // An existing Users row with this email but another sign-in is someone else's
    // history; a new account with the same address doesn't inherit it.
    const sameEmail = await getUserSummaryByEmail(profile.email!);
    if (sameEmail && !known) {
        console.warn('[Auth] Refused an invitation: its address belongs to an account with another sign-in');
        return false;
    }

    const user = await resolveOrCreateUser({ signIn, email: profile.email!, emailVerified: profile.emailVerified, name: profile.name, image: profile.image });
    const client = await getClient();
    try {
        await client.query('BEGIN');
        const activated = await activateInvitation(invitation.Id, { userId: user.id }, client);
        if (activated) {
            await insertMemberLog({ action: 'accepted', memberId: activated.Id, email: activated.Email, role: activated.Role, actorId: user.id }, client);
        }
        await client.query('COMMIT');
        return activated !== null;
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}
