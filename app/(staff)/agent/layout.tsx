import StaffShell from '@/components/staff/StaffShell';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/agents.css';

/** Every /agent page sits in the staff shell. Each page and action still checks the role itself. */
export default async function AgentLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole('agent');
  return (
    <StaffShell user={me} section="agent">
      {children}
    </StaffShell>
  );
}
