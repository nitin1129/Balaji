import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import AuthShell from '@/components/auth/AuthShell';
import { homeFor, safeNext } from '@/lib/roles';
import { currentUser } from '@/lib/server/guard';
import { needHelp } from '@/lib/domain/settings';
import { getPublicSettings } from '@/lib/server/settings';
import SignupForm from './SignupForm';

export const metadata: Metadata = {
  title: 'Create an account · Bus Radio',
  robots: { index: false },
};

type Props = { searchParams: Promise<{ next?: string | string[] }> };

/** Customers sign themselves up here; staff and agents get their accounts another way. */
export default async function SignupPage({ searchParams }: Props) {
  const { next: rawNext } = await searchParams;
  const next = safeNext(typeof rawNext === 'string' ? rawNext : null);

  // signed in already (or just signed up): on to where they were going
  const me = await currentUser();
  if (me) redirect(next ?? homeFor(me.role));
  const support = needHelp(await getPublicSettings())?.phone ?? null;

  const login = next ? `/login?next=${encodeURIComponent(next)}` : '/login';

  return (
    <AuthShell
      support={support}
      title="Create your account"
      intro="To send seat requests and keep your bookings in one place."
      footer={
        <p>
          Already have an account? <Link className="auth-link" href={login}>Sign in</Link>
        </p>
      }
    >
      <SignupForm next={next} />
    </AuthShell>
  );
}
