import { connection } from 'next/server';
import { signInButtons, type SignInButton } from '@/lib/auth/providers';
import SignInClient from './SignInClient';

/**
 * The sign-in page shows a button for each provider this instance has set up, and
 * only those (#76, mockup F1/F2). Which ones are set up is a server setting read
 * per request, so a Docker image configured at run time shows the right buttons.
 */
export default async function SignInPage() {
  let buttons: SignInButton[] = [];
  // The static export has no server and no sign-in; it never reaches this page's
  // providers. Returning before connection() lets it prerender the shell.
  if (process.env.BUILD_TARGET !== 'static') {
    await connection();
    buttons = signInButtons();
  }
  return <SignInClient buttons={buttons} />;
}
