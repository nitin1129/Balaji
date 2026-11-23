import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import ScheduleForm from '@/components/staff/schedules/ScheduleForm';
import { istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { scheduleChoices } from '@/lib/server/schedules';

export const metadata: Metadata = { title: 'Allocate a bus · Bus Radio admin' };

/** Put a bus on a route with its crew: saving makes the trips. */
export default async function NewSchedulePage() {
  await requireRole('admin');
  const choices = await scheduleChoices();

  return (
    <div className="sf-page sch-page">
      <PageHeader title="Allocate a bus" description="Put a bus on a route at a time of day, with its driver and conductor. Saving makes the trips." />
      <ScheduleForm {...choices} today={istDateKey(new Date())} />
    </div>
  );
}
