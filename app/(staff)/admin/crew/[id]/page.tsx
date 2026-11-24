import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { EditCard, EditTrigger } from '@/components/staff/EditCard';
import { InfoCard, InfoRows, ProfileBody, ProfileHero, Timeline, UpcomingTrips, type Stat } from '@/components/staff/Profile';
import CrewDocuments from '@/components/staff/crew/CrewDocuments';
import CrewForm from '@/components/staff/crew/CrewForm';
import CrewPhoto, { CrewAvatar } from '@/components/staff/crew/CrewPhoto';
import CrewProfileForm from '@/components/staff/crew/CrewProfileForm';
import CrewStatus from '@/components/staff/crew/CrewStatus';
import { CalendarIcon, FileIcon, PersonIcon, PhoneIcon, PlusIcon, ShieldIcon } from '@/components/icons';
import { documentStatus, documentTitle, documentTypesFor, formatDateKey, isDateKey } from '@/lib/domain/documents';
import { formatIstDate, formatPhone, istDateKey } from '@/lib/format';
import { crewRoleTitle, getCrew } from '@/lib/server/crew';
import { listCrewDocuments } from '@/lib/server/crew-documents';
import { requireRole } from '@/lib/server/guard';
import { activityFor } from '@/lib/server/overview';
import { tripsAhead, upcomingTrips } from '@/lib/server/trips';

export const metadata: Metadata = { title: 'Crew member · Bus Radio admin' };

/** A date key as "5 Dec 2026". */
const longDate = (key: string) => (isDateKey(key) ? formatDateKey(key) : key);

/**
 * A driver's or cleaner's file, view first: who they are at a glance (their livery header with
 * how their papers stand), then their details and personal details (Edit turns each card into its
 * form), their documents, photo and status; beside them, their coming trips, their papers in short
 * and what has happened to their file. Photos and copies are private: they are served only by
 * /admin/files, to admins.
 */
export default async function CrewMemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const member = await getCrew(/^\d{1,15}$/.test(id) ? Number(id) : 0);
  if (!member) notFound();
  const now = new Date();
  const [documents, activity, trips, ahead] = await Promise.all([
    listCrewDocuments(member.id),
    activityFor('crew', member.id, 20),
    upcomingTrips(member.role === 'driver' ? { driverId: member.id } : { cleanerId: member.id }, { now, limit: 5 }),
    tripsAhead(member.role === 'driver' ? { driverId: member.id } : { cleanerId: member.id }),
  ]);
  const today = istDateKey(now);

  // how their papers stand, in a few words
  const kinds = documentTypesFor(member.role).filter((t) => t !== 'other');
  const statuses = documents.map((d) => documentStatus(d.expiresOn, today).status);
  const expired = statuses.filter((s) => s === 'expired').length;
  const soon = statuses.filter((s) => s === 'soon').length;
  const missing = kinds.filter((t) => !documents.some((d) => d.type === t)).length;
  const papers =
    expired > 0 ? `${expired} expired` : soon > 0 ? `${soon} to renew soon` : missing === 0 ? 'All on file' : `${missing} of ${kinds.length} not on file`;
  const phone = formatPhone(member.phone);
  const licence = member.licenceNo ? `${member.licenceNo}${member.licenceClass ? ` (${member.licenceClass})` : ''}` : null;
  const word = member.role === 'driver' ? 'driver' : 'cleaner';

  const stats: Stat[] = [
    { label: 'Papers', icon: ShieldIcon, value: papers, tone: expired > 0 ? 'bad' : soon > 0 ? 'warn' : undefined },
    { label: 'Trips coming up', icon: CalendarIcon, value: trips.length === 5 ? '5 or more' : String(trips.length) },
    ...(member.joinedOn ? [{ label: 'Joined', icon: PersonIcon, value: longDate(member.joinedOn) }] : [{ label: 'Added', icon: PersonIcon, value: formatIstDate(member.createdAt) }]),
  ];

  const blood = member.bloodGroup;
  const emergency = member.emergencyName || member.emergencyPhone ? [member.emergencyName, member.emergencyPhone ? formatPhone(member.emergencyPhone) : null].filter(Boolean).join(', ') : null;

  return (
    <div className="sf-page pf-page">
      <ProfileHero
        title={member.name}
        media={<CrewAvatar name={member.name} photoPath={member.photoPath} size="lg" />}
        badges={
          <>
            <Badge tone="plain">{crewRoleTitle(member.role)}</Badge>
            {member.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
            {expired > 0 ? <Badge tone="danger">Papers expired</Badge> : soon > 0 ? <Badge tone="warning">Papers to renew</Badge> : null}
          </>
        }
        meta={licence ? `${phone}, licence ${licence}` : phone}
        actions={
          <>
            <EditTrigger card="cw-card-details">Edit details</EditTrigger>
            <Button href="#cw-h-docs-sec" icon={FileIcon}>
              Documents
            </Button>
          </>
        }
        stats={stats}
      />

      <ProfileBody
        main={
          <>
            <EditCard
              id="cw-card-details"
              icon={<PhoneIcon />}
              title="Details"
              meta="Who they are and how the office and conductors reach them."
              view={
                <InfoRows
                  rows={[
                    { label: 'Name', value: member.name },
                    { label: 'Mobile', value: phone },
                    ...(member.role === 'driver' ? [{ label: 'Driving licence', value: licence ?? 'Not added', blank: !licence }] : []),
                    { label: 'Role', value: crewRoleTitle(member.role) },
                  ]}
                />
              }
              form={<CrewForm key={member.id} existing={{ id: member.id, role: member.role, name: member.name, phone: member.phone, licenceNo: member.licenceNo }} />}
            />
            <CrewDocuments crewId={member.id} role={member.role} name={member.name} documents={documents} today={today} />
            <EditCard
              id="cw-card-personal"
              icon={<PersonIcon />}
              title="Personal"
              meta="For their file and for the office."
              view={
                <InfoRows
                  rows={[
                    { label: 'Date of birth', value: member.dob ? longDate(member.dob) : 'Not given', blank: !member.dob },
                    { label: 'Blood group', value: blood ?? 'Not given', blank: !blood },
                    { label: 'Date joined', value: member.joinedOn ? longDate(member.joinedOn) : 'Not given', blank: !member.joinedOn },
                    { label: 'Emergency contact', value: emergency ?? 'Not given', blank: !emergency },
                    ...(member.role === 'driver' ? [{ label: 'Licence class', value: member.licenceClass ?? 'Not given', blank: !member.licenceClass }] : []),
                    { label: 'Address', value: member.address ?? 'Not given', blank: !member.address, wide: true },
                    { label: 'Notes', value: member.notes ?? 'None', blank: !member.notes, wide: true },
                  ]}
                />
              }
              form={<CrewProfileForm key={member.id} crewId={member.id} role={member.role} profile={member} today={today} />}
            />
            <CrewPhoto crewId={member.id} name={member.name} photoPath={member.photoPath} />
            <CrewStatus member={{ id: member.id, name: member.name, role: member.role, status: member.status }} tripsAhead={ahead} />
          </>
        }
        side={
          <>
            <UpcomingTrips
              trips={trips}
              now={now}
              empty={`Trips show here once they are on one. Pick them as the ${word} when you allocate a bus or add a trip.`}
              emptyAction={
                member.status === 'active' ? (
                  <Button href={`/admin/trips/new?${member.role}=${member.id}`} size="sm" icon={PlusIcon}>
                    Add one trip
                  </Button>
                ) : undefined
              }
            />
            <InfoCard id="cw-papers" icon={ShieldIcon} title="Papers" meta={papers}>
              <ul className="pp">
                {kinds.map((t) => {
                  const doc = documents.find((d) => d.type === t);
                  const s = doc ? documentStatus(doc.expiresOn, today) : null;
                  return (
                    <li className="pp__item" key={t}>
                      <span className="pp__name">
                        {documentTitle(t)}
                        <span className="pp__when">{!doc ? 'Not on file' : doc.expiresOn ? `Valid till ${longDate(doc.expiresOn)}` : 'No end date'}</span>
                      </span>
                      {!s ? (
                        <Badge tone="neutral">Missing</Badge>
                      ) : s.status === 'expired' ? (
                        <Badge tone="danger">Expired</Badge>
                      ) : s.status === 'soon' ? (
                        <Badge tone="warning">{`${s.days} ${s.days === 1 ? 'day' : 'days'} left`}</Badge>
                      ) : (
                        <Badge tone="success">In date</Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            </InfoCard>
            <Timeline entries={activity} now={now} />
          </>
        }
      />
    </div>
  );
}
