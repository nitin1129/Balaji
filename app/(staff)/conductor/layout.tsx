import StaffShell from '@/components/staff/StaffShell';
import { requireRole } from '@/lib/server/guard';

/** Every /conductor page sits in the staff shell. Each page and action still checks the role itself. */
export default async function ConductorLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole('conductor');
  return (
    <StaffShell user={me} section="conductor">
      {children}
    </StaffShell>
  );
}
