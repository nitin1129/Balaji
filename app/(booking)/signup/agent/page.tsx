import type { Metadata } from 'next';
import Link from 'next/link';
import { asc } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import AuthShell from '@/components/auth/AuthShell';
import { db } from '@/lib/db/client';
import { stops } from '@/lib/db/schema';
import { homeFor } from '@/lib/roles';
import { currentUser } from '@/lib/server/guard';
import { needHelp } from '@/lib/domain/settings';
import { getPublicSettings } from '@/lib/server/settings';
import AgentSignupForm from './AgentSignupForm';
import '@/styles/auth/agent-signup.css';

export const metadata: Metadata = {
  title: 'Join as a travel agent · Bus Radio',
  robots: { index: false },
};

/** Travel agents sign themselves up here; the admin calls them and approves before they can sign in. */
export default async function AgentSignupPage() {
  const me = await currentUser();
  if (me) redirect(homeFor(me.role));
  const support = needHelp(await getPublicSettings())?.phone ?? null;
  // the cities the buses stop in, offered as the agent types theirs
  const rows = await db.selectDistinct({ city: stops.city }).from(stops).orderBy(asc(stops.city)).limit(300);
  const cities = [...new Set(rows.map((r) => r.city.trim()).filter(Boolean))];

  return (
    <AuthShell
      support={support}
      audience="agent"
      title="Join as a travel agent"
      intro="Get Bus Radio enquiries for your city and arrange seats with our conductors."
      footer={
        <p>
          Already approved? <Link className="auth-link" href="/login">Sign in</Link>
        </p>
      }
    >
      <AgentSignupForm cities={cities} />
    </AuthShell>
  );
}
