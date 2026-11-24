import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import ScheduleForm from '@/components/staff/schedules/ScheduleForm';
import { isDateKey } from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { scheduleChoices } from '@/lib/server/schedules';

export const metadata: Metadata = { title: 'Allocate a bus · Bus Radio admin' };

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const idOf = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : undefined);

/** Put a bus on a route with its crew: saving makes the trips. A bus's plan can open it with the bus, route and time picked. */
export default async function NewSchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ bus?: string | string[]; route?: string | string[]; time?: string | string[]; date?: string | string[] }>;
}) {
  await requireRole('admin');
  const sp = await searchParams;
  const choices = await scheduleChoices();
  const time = one(sp.time);
  const date = one(sp.date);

  return (
    <div className="sf-page sch-page">
      <PageHeader title="Allocate a bus" description="Put a bus on a route at a time of day, with its driver and conductor. Saving makes the trips." />
      <ScheduleForm
        {...choices}
        today={istDateKey(new Date())}
        prefill={{
          busId: idOf(one(sp.bus)),
          routeId: idOf(one(sp.route)),
          departTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined,
          dateFrom: isDateKey(date) ? date : undefined,
        }}
      />
    </div>
  );
}
