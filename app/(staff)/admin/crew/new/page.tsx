import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import CrewForm from '@/components/staff/crew/CrewForm';
import { isCrewRole } from '@/lib/server/crew';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Add crew · Bus Radio admin' };

/** Add a driver or a cleaner. `?role=` picks the role to start with. */
export default async function NewCrewPage({ searchParams }: { searchParams: Promise<{ role?: string | string[] }> }) {
  await requireRole('admin');
  const { role } = await searchParams;

  return (
    <div className="sf-page sf-page--narrow">
      <PageHeader title="Add crew" description="A driver or cleaner. They don’t sign in; you pick them when you allocate a bus to a route." />
      <CrewForm defaultRole={isCrewRole(role) ? role : 'driver'} />
    </div>
  );
}
