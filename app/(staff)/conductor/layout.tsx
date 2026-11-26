import StaffShell from '@/components/staff/StaffShell';
import TabBar from '@/components/staff/phone/TabBar';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/field.css';

/** Every /conductor page sits in the staff shell, with the phone tab bar. Each page and action still checks the role itself. */
export default async function ConductorLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole('conductor');
  return (
    <StaffShell user={me} section="conductor">
      <div className="fa-area" data-area="conductor">
        {children}
        <TabBar section="conductor" />
      </div>
    </StaffShell>
  );
}
