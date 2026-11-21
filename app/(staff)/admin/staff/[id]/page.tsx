import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import PageHeader from '@/components/staff/PageHeader';
import StaffForm from '@/components/staff/StaffForm';
import { AccessPanel, PasswordPanel } from '@/components/staff/StaffAccess';
import { formatIstDateTime } from '@/lib/format';
import { roleTitle } from '@/lib/roles';
import { requireRole } from '@/lib/server/guard';
import { activeAdminCount, busChoices, getStaff } from '@/lib/server/staff';

export const metadata: Metadata = { title: 'Staff member · Bus Radio admin' };

/** One staff member: their details, a new password, and switching the account off or on. */
export default async function StaffMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('admin');
  const { id } = await params;
  const staffId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const [member, buses, admins] = await Promise.all([
    getStaff(staffId),
    busChoices(),
    activeAdminCount(),
  ]);
  if (!member) notFound();

  const onlyAdmin = member.role === 'admin' && member.status === 'active' && admins <= 1;
  const facts = [
    roleTitle(member.role),
    member.role === 'conductor' ? (member.busCode ?? 'No bus') : null,
    member.lastSignInAt ? `Last signed in ${formatIstDateTime(member.lastSignInAt)}` : 'Has not signed in yet',
  ].filter(Boolean);

  return (
    <div className="sf-page sf-page--narrow">
      <PageHeader
        title={member.name}
        description={
          <span className="sf-facts">
            {member.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
            {member.id === me.id ? <span className="sf-you">You</span> : null}
            <span>{facts.join(', ')}</span>
          </span>
        }
      />
      <div className="sf-stack">
        <StaffForm
          key={`${member.id}-${member.name}-${member.phone}-${member.email}-${member.busId}-${member.canEditUpi}`}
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
        <PasswordPanel member={{ id: member.id, name: member.name, status: member.status }} isSelf={member.id === me.id} />
        <AccessPanel member={{ id: member.id, name: member.name, status: member.status }} isSelf={member.id === me.id} onlyAdmin={onlyAdmin} />
      </div>
    </div>
  );
}
