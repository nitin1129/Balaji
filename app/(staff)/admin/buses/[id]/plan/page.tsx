import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import PageHeader from '@/components/staff/PageHeader';
import { DayPlan, WeekStrip, WeekTimeline, dayWords, planDays } from '@/components/staff/plan/BusPlanView';
import { BusIcon, PlusIcon } from '@/components/icons';
import { addDays } from '@/lib/domain/documents';
import { continuityProblems, istMinutes, mondayOf } from '@/lib/domain/plan';
import { istDateKey } from '@/lib/format';
import { getBus } from '@/lib/server/buses';
import { currentUser, requireRole } from '@/lib/server/guard';
import { busPlan } from '@/lib/server/trips';

/* /admin/buses/[id]/plan?day=YYYY-MM-DD: one bus's week, Monday to Sunday, and the day picked. */

type Params = { params: Promise<{ id: string }>; searchParams: Promise<{ day?: string | string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const me = await currentUser();
  if (me?.role !== 'admin') return { title: 'Bus plan · Bus Radio admin' };
  const { id } = await params;
  const bus = /^\d{1,12}$/.test(id) ? await getBus(Number(id)) : null;
  return { title: `${bus ? `${bus.code} plan` : 'Bus plan'} · Bus Radio admin` };
}

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

export default async function BusPlanPage({ params, searchParams }: Params) {
  await requireRole('admin');
  const { id } = await params;
  const sp = await searchParams;
  const bus = /^\d{1,12}$/.test(id) ? await getBus(Number(id)) : null;
  if (!bus) notFound();

  const now = new Date();
  const today = istDateKey(now);
  const asked = typeof sp.day === 'string' ? sp.day : '';
  const day = isDay(asked) ? asked : today;
  const monday = mondayOf(day);
  const plan = await busPlan(bus.id, { fromDate: monday, days: 7 });

  // each trip against the one before it, starting from where the bus was before Monday
  const problems = new Map(continuityProblems(plan.before ? [plan.before, ...plan.trips] : plan.trips).map((p) => [p.tripId, p]));
  const days = planDays(monday, plan.trips, plan.before, today, problems);
  const picked = days.find((d) => d.key === day)!;
  const live = [plan.before, ...plan.trips].filter((t) => t && t.status !== 'cancelled' && t.departAt < new Date(`${day}T00:00:00+05:30`));
  const startsIn = live.length ? live[live.length - 1]! : null;
  const weekTrips = plan.trips.filter((t) => t.status !== 'cancelled').length;
  const weekWarnings = days.reduce((n, d) => n + d.warnings, 0);

  const base = `/admin/buses/${bus.id}/plan`;
  const hrefFor = (key: string, tripId?: number) => `${base}?day=${key}${tripId ? `#pl-trip-${tripId}` : '#pl-day'}`;

  return (
    <div className="sf-page pl-page">
      <PageHeader
        title={`${bus.code} plan`}
        description={
          <>
            <span>{bus.name}</span>
            <span className="pl-head__badges">
              <Badge tone="plain">{bus.typeLine}</Badge>
              {bus.isActive ? <Badge tone="success">In service</Badge> : <Badge tone="neutral">Out of service</Badge>}
              {weekWarnings > 0 ? <Badge tone="warning">{`${weekWarnings} to check this week`}</Badge> : null}
            </span>
          </>
        }
        actions={
          <>
            <Button href={`/admin/buses/${bus.id}`} icon={BusIcon}>
              Bus page
            </Button>
            <Button href={`/admin/trips/new?bus=${bus.id}&date=${day >= today ? day : today}`} icon={PlusIcon}>
              Add one trip
            </Button>
          </>
        }
      />

      <WeekStrip
        label={`Week of ${dayWords(monday)}`}
        days={days.map((d) => ({ key: d.key, isToday: d.isToday, count: d.trips.filter((t) => t.status !== 'cancelled').length, warnings: d.warnings }))}
        selected={day}
        hrefFor={(key) => `${base}?day=${key}`}
        prevHref={`${base}?day=${addDays(day, -7)}`}
        nextHref={`${base}?day=${addDays(day, 7)}`}
        todayHref={mondayOf(today) === monday ? undefined : `${base}?day=${today}`}
      />
      <p className="pl-week__sum" role="status">
        {weekTrips === 0 ? 'No trips this week.' : `${weekTrips} ${weekTrips === 1 ? 'trip' : 'trips'} this week`}
        {weekWarnings > 0 ? `, ${weekWarnings} with something to check.` : weekTrips > 0 ? '.' : ''}
      </p>

      <div className="pl-layout">
        <WeekTimeline days={days} selected={day} problems={problems} hrefFor={hrefFor} nowMin={istMinutes(now)} />
        <DayPlan key={day} day={picked} busId={bus.id} busCode={bus.code} startsIn={startsIn} problems={problems} now={now} />
      </div>
    </div>
  );
}
