import StaffShell from '@/components/staff/StaffShell';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/field.css';

/** Every /team page sits in the staff shell. Each page and action still checks the role itself. */
export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole('team');
  return (
    <StaffShell user={me} section="team">
      <div className="fa-area" data-area="team">
        {children}
      </div>
    </StaffShell>
  );
}
