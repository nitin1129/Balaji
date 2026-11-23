import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { ProfileHeader } from '@/components/staff/FormLayout';
import SectionNav from '@/components/staff/SectionNav';
import CrewDocuments from '@/components/staff/crew/CrewDocuments';
import CrewForm from '@/components/staff/crew/CrewForm';
import CrewPhoto, { CrewAvatar } from '@/components/staff/crew/CrewPhoto';
import CrewProfileForm from '@/components/staff/crew/CrewProfileForm';
import CrewStatus from '@/components/staff/crew/CrewStatus';
import { FileIcon } from '@/components/icons';
import { documentStatus, documentTypesFor } from '@/lib/domain/documents';
import { formatIstDate, formatPhone, istDateKey } from '@/lib/format';
import { crewRoleTitle, getCrew } from '@/lib/server/crew';
import { listCrewDocuments } from '@/lib/server/crew-documents';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Crew member · Bus Radio admin' };

const NAV = [
  { id: 'cw-h-details-sec', label: 'Details' },
  { id: 'cw-h-docs-sec', label: 'Documents' },
  { id: 'cp-h-personal-sec', label: 'Personal' },
  { id: 'cw-h-photo-sec', label: 'Photo' },
  { id: 'cw-h-status-sec', label: 'Status' },
];

/**
 * A driver's or cleaner's file: who they are at a glance (with how their papers stand), then their
 * details, documents, personal details, photo and status, with their ID card beside them. Photos
 * and copies are private: they are served only by /admin/files, to admins.
 */
export default async function CrewMemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const member = await getCrew(/^\d{1,15}$/.test(id) ? Number(id) : 0);
  if (!member) notFound();
  const documents = await listCrewDocuments(member.id);
  const today = istDateKey(new Date());

  // how their papers stand, in a few words
  const kinds = documentTypesFor(member.role).filter((t) => t !== 'other');
  const statuses = documents.map((d) => documentStatus(d.expiresOn, today).status);
  const expired = statuses.filter((s) => s === 'expired').length;
  const soon = statuses.filter((s) => s === 'soon').length;
  const missing = kinds.filter((t) => !documents.some((d) => d.type === t)).length;
  const papers =
    expired > 0 ? `${expired} expired` : soon > 0 ? `${soon} to renew soon` : missing === 0 ? 'All on file' : `${missing} of ${kinds.length} not on file`;
  const muted = (text: string) => <span className="is-muted">{text}</span>;

  return (
    <div className="sf-page">
      <ProfileHeader
        title={member.name}
        media={<CrewAvatar name={member.name} photoPath={member.photoPath} />}
        badges={
          <>
            <Badge tone="plain">{crewRoleTitle(member.role)}</Badge>
            {member.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
            {expired > 0 ? <Badge tone="danger">Papers expired</Badge> : soon > 0 ? <Badge tone="warning">Papers to renew</Badge> : null}
          </>
        }
        facts={[
          { label: 'Mobile', value: formatPhone(member.phone) },
          ...(member.role === 'driver'
            ? [{ label: 'Licence', value: member.licenceNo ? `${member.licenceNo}${member.licenceClass ? ` (${member.licenceClass})` : ''}` : muted('Not added') }]
            : []),
          { label: 'Papers', value: papers },
          { label: 'Added', value: formatIstDate(member.createdAt) },
        ]}
        actions={
          <Button href="#cw-h-docs-sec" icon={FileIcon}>
            Documents
          </Button>
        }
      />
      <SectionNav items={NAV} />
      <CrewForm
        key={`${member.id}-${member.name}-${member.phone}-${member.licenceNo}`}
        existing={{ id: member.id, role: member.role, name: member.name, phone: member.phone, licenceNo: member.licenceNo }}
        file={{
          photoPath: member.photoPath,
          licenceClass: member.licenceClass,
          papers: documents.map((d) => ({ type: d.type, expiresOn: d.expiresOn })),
          today,
        }}
        after={
          <>
            <CrewDocuments crewId={member.id} role={member.role} name={member.name} documents={documents} today={today} />
            <CrewProfileForm
              key={`p-${[member.dob, member.bloodGroup, member.joinedOn, member.address, member.emergencyName, member.emergencyPhone, member.licenceClass, member.notes].join('|')}`}
              crewId={member.id}
              role={member.role}
              profile={member}
              today={today}
            />
            <CrewPhoto crewId={member.id} name={member.name} photoPath={member.photoPath} />
            <CrewStatus member={{ id: member.id, name: member.name, role: member.role, status: member.status }} />
          </>
        }
      />
    </div>
  );
}
