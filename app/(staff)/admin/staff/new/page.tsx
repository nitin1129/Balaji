import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import StaffForm from '@/components/staff/StaffForm';
import { isStaffRole } from '@/lib/roles';
import { requireRole } from '@/lib/server/guard';
import { busChoices } from '@/lib/server/staff';

export const metadata: Metadata = { title: 'Add staff · Bus Radio admin' };

/** Add a conductor, ticket team member or admin. `?role=` picks the role to start with. */
export default async function NewStaffPage({ searchParams }: { searchParams: Promise<{ role?: string | string[] }> }) {
  await requireRole('admin');
  const { role } = await searchParams;
  const buses = await busChoices();

  return (
    <div className="sf-page sf-page--narrow">
      <PageHeader title="Add staff" description="They can sign in as soon as you add them. Nobody else can create staff accounts." />
      <StaffForm buses={buses} defaultRole={typeof role === 'string' && isStaffRole(role) ? role : 'conductor'} />
    </div>
  );
}
