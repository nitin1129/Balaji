import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import PageHeader from '@/components/staff/PageHeader';
import CrewDocuments from '@/components/staff/crew/CrewDocuments';
import CrewForm from '@/components/staff/crew/CrewForm';
import CrewPhoto, { CrewAvatar } from '@/components/staff/crew/CrewPhoto';
import CrewProfileForm from '@/components/staff/crew/CrewProfileForm';
import CrewStatus from '@/components/staff/crew/CrewStatus';
import { formatIstDate, formatPhone, istDateKey } from '@/lib/format';
import { crewRoleTitle, getCrew } from '@/lib/server/crew';
import { listCrewDocuments } from '@/lib/server/crew-documents';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Crew member · Bus Radio admin' };

/**
 * A driver's or cleaner's file: their papers first (what needs renewing shows at a glance), then
 * their contact details, photo, personal details and status. Photos and copies are private: they
 * are served only by /admin/files, to admins.
 */
export default async function CrewMemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const member = await getCrew(/^\d{1,15}$/.test(id) ? Number(id) : 0);
  if (!member) notFound();
  const documents = await listCrewDocuments(member.id);
  const today = istDateKey(new Date());

  return (
    <div className="sf-page sf-page--narrow">
      <PageHeader
        title={member.name}
        media={<CrewAvatar name={member.name} photoPath={member.photoPath} />}
        description={
          <span className="sf-facts">
            {member.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
            <span>{`${crewRoleTitle(member.role)}, ${formatPhone(member.phone)}`}</span>
            <span className="sf-muted">{`Added ${formatIstDate(member.createdAt)}`}</span>
          </span>
        }
      />
      <div className="sf-stack">
        <CrewDocuments crewId={member.id} role={member.role} name={member.name} documents={documents} today={today} />
        <CrewForm
          key={`${member.id}-${member.name}-${member.phone}-${member.licenceNo}`}
          existing={{ id: member.id, role: member.role, name: member.name, phone: member.phone, licenceNo: member.licenceNo }}
        />
        <CrewPhoto crewId={member.id} name={member.name} photoPath={member.photoPath} />
        <CrewProfileForm
          key={`p-${[member.dob, member.bloodGroup, member.joinedOn, member.address, member.emergencyName, member.emergencyPhone, member.licenceClass, member.notes].join('|')}`}
          crewId={member.id}
          role={member.role}
          profile={member}
          today={today}
        />
        <CrewStatus member={{ id: member.id, name: member.name, role: member.role, status: member.status }} />
      </div>
    </div>
  );
}
