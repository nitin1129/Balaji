import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { IconTile, ProfileHeader } from '@/components/staff/FormLayout';
import ScheduleForm from '@/components/staff/schedules/ScheduleForm';
import { ScheduleIcon, TripIcon } from '@/components/icons';
import { formatDateKey } from '@/lib/domain/documents';
import { describeDays, formatClock } from '@/lib/domain/schedule';
import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { scheduleChoices } from '@/lib/server/choices';
import { getSchedule } from '@/lib/server/schedules';

export const metadata: Metadata = { title: 'Schedule · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One schedule: how it runs and how many trips are left, then its time, last day and crew to change. */
export default async function SchedulePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const [s, choices] = await Promise.all([getSchedule(/^\d{1,15}$/.test(id) ? Number(id) : 0), scheduleChoices()]);
  if (!s) notFound();
  const today = istDateKey(new Date());

  // someone since disabled stays shown on their own schedule
  const keep = <T extends { id: number }>(list: T[], id: number | null, extra: T | null) => (id && extra && !list.some((p) => p.id === id) ? [...list, extra] : list);
  const drivers = keep(choices.drivers, s.driverId, s.driverId && s.driverName ? { id: s.driverId, name: s.driverName, phone: '', note: 'disabled' } : null);
  const conductors = keep(choices.conductors, s.conductorId, s.conductorId && s.conductorName ? { id: s.conductorId, name: s.conductorName, phone: null, note: 'disabled' } : null);
  const cleaners = keep(choices.cleaners, s.cleanerId, s.cleanerId && s.cleanerName ? { id: s.cleanerId, name: s.cleanerName, phone: '', note: 'disabled' } : null);
  const buses = choices.buses.some((b) => b.id === s.busId)
    ? choices.buses
    : [...choices.buses, { id: s.busId, code: s.busCode, name: s.busName, conductorId: null, conductorNames: [] }];
  const routes = choices.routes.some((r) => r.id === s.routeId)
    ? choices.routes
    : [...choices.routes, { id: s.routeId, name: s.routeName, fromCity: '', toCity: '', durationMin: s.durationMin }];

  const ended = s.dateTo < today;
  const nextDay = s.nextAt ? istDateKey(s.nextAt) : null;

  return (
    <div className="sf-page sch-page">
      <ProfileHeader
        title={`${s.busCode} on ${s.routeName}`}
        media={
          <IconTile>
            <ScheduleIcon />
          </IconTile>
        }
        badges={ended ? <Badge tone="neutral">Ended</Badge> : s.dateFrom > today ? <Badge tone="info">Not started</Badge> : <Badge tone="success">Running</Badge>}
        facts={[
          { label: 'Departs', value: formatClock(s.departTime) },
          { label: 'Days', value: describeDays(s.weekdays) },
          { label: 'Dates', value: `${formatDateKey(s.dateFrom)} to ${formatDateKey(s.dateTo)}` },
          { label: 'Trips ahead', value: s.tripsAhead > 0 ? plural(s.tripsAhead, 'trip') : <span className="is-muted">None</span> },
          { label: 'Next trip', value: s.nextAt ? `${formatIstTime(s.nextAt)}, ${formatIstDate(s.nextAt)}` : <span className="is-muted">None</span> },
        ]}
        actions={
          <Button href={nextDay ? `/admin/trips?date=${nextDay}&bus=${s.busId}` : `/admin/trips?bus=${s.busId}`} icon={TripIcon}>
            Trips
          </Button>
        }
      />
      <ScheduleForm
        key={`${s.departTime}-${s.dateTo}-${s.driverId}-${s.conductorId}-${s.cleanerId}`}
        buses={buses}
        routes={routes}
        drivers={drivers}
        conductors={conductors}
        cleaners={cleaners}
        today={today}
        existing={{
          id: s.id,
          busId: s.busId,
          routeId: s.routeId,
          departTime: s.departTime,
          weekdays: s.weekdays,
          dateFrom: s.dateFrom,
          dateTo: s.dateTo,
          driverId: s.driverId,
          conductorId: s.conductorId,
          cleanerId: s.cleanerId,
        }}
      />
    </div>
  );
}
