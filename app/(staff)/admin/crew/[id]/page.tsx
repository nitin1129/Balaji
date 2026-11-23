import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import PageHeader from '@/components/staff/PageHeader';
import CrewForm from '@/components/staff/crew/CrewForm';
import CrewStatus from '@/components/staff/crew/CrewStatus';
import { formatIstDate } from '@/lib/format';
import { crewRoleTitle, getCrew } from '@/lib/server/crew';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Crew member · Bus Radio admin' };

/** One driver or cleaner: their details, and disabling or enabling them. */
export default async function CrewMemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const member = await getCrew(/^\d{1,15}$/.test(id) ? Number(id) : 0);
  if (!member) notFound();

  return (
    <div className="sf-page sf-page--narrow">
      <PageHeader
        title={member.name}
        description={
          <span className="sf-facts">
            {member.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
            <span>{`${crewRoleTitle(member.role)}, added ${formatIstDate(member.createdAt)}`}</span>
          </span>
        }
      />
      <div className="sf-stack">
        <CrewForm
          key={`${member.id}-${member.name}-${member.phone}-${member.licenceNo}`}
          existing={{ id: member.id, role: member.role, name: member.name, phone: member.phone, licenceNo: member.licenceNo }}
        />
        <CrewStatus member={{ id: member.id, name: member.name, role: member.role, status: member.status }} />
      </div>
    </div>
  );
}
