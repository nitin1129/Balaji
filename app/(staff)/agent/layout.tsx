import StaffShell from '@/components/staff/StaffShell';
import TabBar from '@/components/staff/phone/TabBar';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/agents.css';
import '@/styles/staff/field.css';

/** Every /agent page sits in the staff shell, with the phone tab bar. Each page and action still checks the role itself. */
export default async function AgentLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole('agent');
  return (
    <StaffShell user={me} section="agent">
      <div className="fa-area" data-area="agent">
        {children}
        <TabBar section="agent" />
      </div>
    </StaffShell>
  );
}
