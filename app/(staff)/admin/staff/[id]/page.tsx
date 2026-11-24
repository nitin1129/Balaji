import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { EditCard, EditTrigger } from '@/components/staff/EditCard';
import { InfoRows, ProfileBody, ProfileHero, Timeline, UpcomingTrips, type Stat } from '@/components/staff/Profile';
import StaffForm from '@/components/staff/StaffForm';
import { AccessPanel, PasswordPanel } from '@/components/staff/StaffAccess';
import { BusIcon, CalendarIcon, ClockIcon, KeyIcon, PersonIcon, PhoneIcon, PlusIcon, PowerIcon, WalletIcon } from '@/components/icons';
import { formatIstDate, formatIstDateTime, formatPhone, initials } from '@/lib/format';
import { roleTitle } from '@/lib/roles';
import { requireRole } from '@/lib/server/guard';
import { activityFor } from '@/lib/server/overview';
import { activeAdminCount, busChoices, getStaff } from '@/lib/server/staff';
import { tripsAhead, upcomingTrips } from '@/lib/server/trips';

export const metadata: Metadata = { title: 'Staff member · Bus Radio admin' };

/**
 * One staff member, view first: who they are at a glance (their livery header with a few key
 * figures), then their contact details (Edit turns the card into its form), a new password and
 * switching the account off or on; beside them, a conductor's coming trips and what has happened
 * to the account.
 */
export default async function StaffMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('admin');
  const { id } = await params;
  const staffId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const [member, buses, admins] = await Promise.all([getStaff(staffId), busChoices(), activeAdminCount()]);
  if (!member) notFound();

  const now = new Date();
  const isConductor = member.role === 'conductor';
  const [activity, trips, ahead] = await Promise.all([
    activityFor('user', member.id, 20, undefined, { exclude: ['sign_in'] }),
    isConductor ? upcomingTrips({ conductorId: member.id }, { now, limit: 5 }) : Promise.resolve([]),
    isConductor ? tripsAhead({ conductorId: member.id }) : Promise.resolve(0),
  ]);

  const onlyAdmin = member.role === 'admin' && member.status === 'active' && admins <= 1;
  const isSelf = member.id === me.id;
  const phone = member.phone ? formatPhone(member.phone) : null;

  const stats: Stat[] = [
    { label: 'Last signed in', icon: ClockIcon, value: member.lastSignInAt ? formatIstDateTime(member.lastSignInAt, now) : 'Not yet' },
    ...(isConductor
      ? [
          { label: 'Usual bus', icon: BusIcon, value: member.busCode ?? 'None' },
          { label: 'Trips coming up', icon: CalendarIcon, value: trips.length === 5 ? '5 or more' : String(trips.length) },
        ]
      : member.role === 'team'
        ? [{ label: 'UPI IDs', icon: WalletIcon, value: member.canEditUpi ? 'May edit' : 'Can’t edit' }]
        : []),
    { label: 'Added', icon: PersonIcon, value: formatIstDate(member.createdAt) },
  ];

  return (
    <div className="sf-page pf-page">
      <ProfileHero
        title={member.name}
        media={
          <span className="pf-avatar" aria-hidden="true">
            {initials(member.name)}
          </span>
        }
        badges={
          <>
            <Badge tone="plain">{roleTitle(member.role)}</Badge>
            {member.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
            {isSelf ? <span className="sf-you">You</span> : null}
          </>
        }
        meta={phone || member.email ? `Signs in with ${[phone, member.email].filter(Boolean).join(' or ')}` : 'No phone or email to sign in with'}
        actions={
          <>
            <EditTrigger card="sf-card-contact">Edit details</EditTrigger>
            <Button href="#sf-h-newpass-sec" icon={KeyIcon}>
              New password
            </Button>
            {/* switching the account off or on happens in the Access panel, with its confirmation */}
            {isSelf ? null : (
              <Button href="#sf-h-access-sec" variant={member.status === 'active' ? 'danger' : 'secondary'} icon={PowerIcon}>
                {member.status === 'active' ? 'Disable' : 'Enable'}
              </Button>
            )}
          </>
        }
        stats={stats}
      />

      <ProfileBody
        main={
          <>
            <EditCard
              id="sf-card-contact"
              icon={<PhoneIcon />}
              title="Contact and sign-in"
              meta="What they sign in with, and how the office reaches them."
              view={
                <InfoRows
                  rows={[
                    { label: 'Name', value: member.name },
                    { label: 'Mobile', value: phone ?? 'Not given', blank: !phone },
                    { label: 'Email', value: member.email ?? 'Not given', blank: !member.email },
                    ...(isConductor ? [{ label: 'Usual bus', value: member.busCode ?? 'None', blank: !member.busCode }] : []),
                    ...(member.role === 'team' ? [{ label: 'UPI IDs', value: member.canEditUpi ? 'May edit' : 'Can’t edit' }] : []),
                  ]}
                />
              }
              form={
                <StaffForm
                  key={member.id}
                  buses={buses}
                  existing={{
                    id: member.id,
                    role: member.role,
                    name: member.name,
                    phone: member.phone,
                    email: member.email,
                    busId: member.busId,
                    canEditUpi: member.canEditUpi,
                    status: member.status,
                  }}
                />
              }
            />
            <PasswordPanel member={{ id: member.id, name: member.name, status: member.status }} isSelf={isSelf} />
            <AccessPanel member={{ id: member.id, name: member.name, status: member.status }} isSelf={isSelf} onlyAdmin={onlyAdmin} tripsAhead={ahead} />
          </>
        }
        side={
          <>
            {isConductor ? (
              <UpcomingTrips
                trips={trips}
                now={now}
                empty="Trips show here once they are on one. Pick them as the conductor when you allocate a bus or add a trip."
                emptyAction={
                  member.status === 'active' ? (
                    <Button href={`/admin/trips/new?conductor=${member.id}`} size="sm" icon={PlusIcon}>
                      Add one trip
                    </Button>
                  ) : undefined
                }
              />
            ) : null}
            <Timeline entries={activity} now={now} />
          </>
        }
      />
    </div>
  );
}
