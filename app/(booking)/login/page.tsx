import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import AuthShell from '@/components/auth/AuthShell';
import { homeFor, safeNext } from '@/lib/roles';
import { currentUser } from '@/lib/server/guard';
import { needHelp } from '@/lib/domain/settings';
import { getPublicSettings } from '@/lib/server/settings';
import LoginForm from './LoginForm';

export const metadata: Metadata = {
  title: 'Sign in · Bus Radio',
  robots: { index: false },
};

type Props = { searchParams: Promise<{ next?: string | string[] }> };

/** The one sign-in page, for every role. */
export default async function LoginPage({ searchParams }: Props) {
  const { next: rawNext } = await searchParams;
  const next = safeNext(typeof rawNext === 'string' ? rawNext : null);

  // already signed in (or just signed in): straight on to where they were going, or their own page
  const me = await currentUser();
  if (me) redirect(next ?? homeFor(me.role));
  const support = needHelp(await getPublicSettings())?.phone ?? null;

  const signup = next ? `/signup?next=${encodeURIComponent(next)}` : '/signup';

  return (
    <AuthShell
      support={support}
      title="Sign in"
      intro="Use the email or phone number on your account."
      footer={
        <>
          <p>
            New here? <Link className="auth-link" href={signup}>Create an account</Link>
          </p>
          <p>Staff: ask the admin for an account.</p>
          <p>
            Are you a travel agent? <Link className="auth-link" href="/signup/agent">Join</Link>
          </p>
        </>
      }
    >
      <LoginForm next={next} />
    </AuthShell>
  );
}
