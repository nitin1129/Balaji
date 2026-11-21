import StaffShell from '@/components/staff/StaffShell';
import { requireRole } from '@/lib/server/guard';

/** Every /admin page sits in the staff shell. Each page and action still checks the role itself. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole('admin');
  return (
    <StaffShell user={me} section="admin">
      {children}
    </StaffShell>
  );
}
