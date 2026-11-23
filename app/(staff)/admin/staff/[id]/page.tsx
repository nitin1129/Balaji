import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { ProfileHeader } from '@/components/staff/FormLayout';
import SectionNav from '@/components/staff/SectionNav';
import StaffForm from '@/components/staff/StaffForm';
import { AccessPanel, PasswordPanel } from '@/components/staff/StaffAccess';
import { KeyIcon } from '@/components/icons';
import { formatIstDateTime, formatPhone, initials } from '@/lib/format';
import { roleTitle } from '@/lib/roles';
import { requireRole } from '@/lib/server/guard';
import { activeAdminCount, busChoices, getStaff } from '@/lib/server/staff';

export const metadata: Metadata = { title: 'Staff member · Bus Radio admin' };

const NAV = [
  { id: 'sf-h-details-sec', label: 'Details' },
  { id: 'sf-h-newpass-sec', label: 'Password' },
  { id: 'sf-h-access-sec', label: 'Access' },
];

/** One staff member: who they are at a glance, their details, a new password, and switching the account off or on. */
export default async function StaffMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('admin');
  const { id } = await params;
  const staffId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const [member, buses, admins] = await Promise.all([getStaff(staffId), busChoices(), activeAdminCount()]);
  if (!member) notFound();

  const onlyAdmin = member.role === 'admin' && member.status === 'active' && admins <= 1;
  const muted = (text: string) => <span className="is-muted">{text}</span>;
  const facts = [
    { label: 'Phone', value: member.phone ? formatPhone(member.phone) : muted('Not given') },
    { label: 'Email', value: member.email ?? muted('Not given') },
    ...(member.role === 'conductor' ? [{ label: 'Usual bus', value: member.busCode ?? muted('None') }] : []),
    { label: 'Last signed in', value: member.lastSignInAt ? formatIstDateTime(member.lastSignInAt) : muted('Not yet') },
  ];

  return (
    <div className="sf-page">
      <ProfileHeader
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
            {member.id === me.id ? <span className="sf-you">You</span> : null}
          </>
        }
        facts={facts}
        actions={
          <Button href="#sf-h-newpass-sec" icon={KeyIcon}>
            Set a new password
          </Button>
        }
      />
      <SectionNav items={NAV} />
      {/* keyed by the person only, not their values: a save must not rebuild the panels under it and lose what is typed there */}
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
        after={
          <>
            <PasswordPanel member={{ id: member.id, name: member.name, status: member.status }} isSelf={member.id === me.id} />
            <AccessPanel member={{ id: member.id, name: member.name, status: member.status }} isSelf={member.id === me.id} onlyAdmin={onlyAdmin} />
          </>
        }
      />
    </div>
  );
}
