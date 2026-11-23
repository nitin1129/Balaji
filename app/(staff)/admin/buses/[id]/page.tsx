import type { Metadata } from 'next';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import { IconTile, ProfileHeader } from '@/components/staff/FormLayout';
import SectionNav from '@/components/staff/SectionNav';
import BusDetailsForm from '@/components/staff/buses/BusDetailsForm';
import DeleteBus from '@/components/staff/buses/DeleteBus';
import LayoutEditor from '@/components/staff/buses/LayoutEditor';
import PhotoManager from '@/components/staff/buses/PhotoManager';
import Button from '@/components/staff/Button';
import { WeekStrip } from '@/components/staff/plan/BusPlanView';
import { BusIcon, CalendarIcon, PlusIcon } from '@/components/icons';
import { continuityProblems } from '@/lib/domain/plan';
import { addDays } from '@/lib/domain/documents';
import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';
import { busPlan, whereabouts } from '@/lib/server/trips';
import { seatSummary } from '@/lib/domain/layout';
import { currentUser, requireRole } from '@/lib/server/guard';
import { getBus } from '@/lib/server/buses';

/* A bus's page: its header (cover, number, type, status and the key facts), section links, its plan
   for the next seven days (where it is now, each day's trips, a link into the day planner), then the
   seat layout editor with its seat inspector and, beside them, the details form, the photos and, at
   the foot, deleting the bus. Two columns on wide screens, one on phones. */

type Params = { params: Promise<{ id: string }> };

const NAV = [
  { id: 'bp-plan', label: 'Plan' },
  { id: 'bp-layout', label: 'Layout' },
  { id: 'bp-details', label: 'Details' },
  { id: 'bp-photos', label: 'Photos' },
];

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  // a bus's code is staff-only: look it up only for an admin, so a 403 page never carries it
  const me = await currentUser();
  if (me?.role !== 'admin') return { title: 'Bus · Bus Radio admin' };
  const { id } = await params;
  const bus = /^\d{1,12}$/.test(id) ? await getBus(Number(id)) : null;
  return { title: `${bus ? bus.code : 'Bus'} · Bus Radio admin` };
}

export default async function BusPage({ params }: Params) {
  await requireRole('admin');
  const { id } = await params;
  const bus = /^\d{1,12}$/.test(id) ? await getBus(Number(id)) : null;
  if (!bus) notFound();

  const now = new Date();
  const today = istDateKey(now);
  const [plan, where] = await Promise.all([busPlan(bus.id, { fromDate: today, days: 7 }), whereabouts(bus.id, now)]);
  const problems = new Set(continuityProblems(plan.before ? [plan.before, ...plan.trips] : plan.trips).map((p) => p.tripId));
  const week = Array.from({ length: 7 }, (_, i) => {
    const key = addDays(today, i);
    const leaving = plan.trips.filter((t) => istDateKey(t.departAt) === key && t.status !== 'cancelled');
    return { key, isToday: i === 0, count: leaving.length, warnings: leaving.filter((t) => problems.has(t.id) && !t.isPast).length };
  });
  const cover = bus.photos[0];
  const muted = (text: string) => <span className="is-muted">{text}</span>;

  return (
    <div className="bx-page bp-page">
      <ProfileHeader
        title={bus.code}
        media={
          cover ? (
            <span className="pf-tile pf-tile--photo">
              <Image src={`/uploads/${cover.path}`} alt="" width={112} height={112} />
            </span>
          ) : (
            <IconTile>
              <BusIcon />
            </IconTile>
          )
        }
        badges={
          <>
            <Badge tone="plain">{bus.typeLine}</Badge>
            {bus.isActive ? <Badge tone="success">In service</Badge> : <Badge tone="neutral">Out of service</Badge>}
            {bus.problems.length > 0 ? <Badge tone="warning">Layout needs fixing</Badge> : null}
          </>
        }
        facts={[
          { label: 'Name', value: bus.name },
          { label: 'Seats', value: seatSummary(bus.seats) },
          { label: 'Registration', value: bus.registration ?? muted('Not given') },
          { label: 'Make and model', value: bus.makeModel ?? muted('Not given') },
        ]}
      />
      <SectionNav items={NAV} />

      <section className="st-panel bp-plan" id="bp-plan" aria-labelledby="bp-plan-title">
        <div className="st-panel__head">
          <div>
            <h2 className="st-panel__title" id="bp-plan-title">
              Plan
            </h2>
            <p className="st-panel__meta">
              {where
                ? `${where.at > now ? `On the way to ${where.city}, in at` : `In ${where.city} since`} ${formatIstTime(where.at)}${istDateKey(where.at) === today ? '' : `, ${formatIstDate(where.at)}`}`
                : 'No trips yet, so it can start anywhere'}
            </p>
          </div>
          <div className="bp-plan__actions">
            <Button href={`/admin/trips/new?bus=${bus.id}${where ? `&from=${encodeURIComponent(where.city)}` : ''}`} icon={PlusIcon} size="sm">
              Add one trip
            </Button>
            <Button href={`/admin/buses/${bus.id}/plan`} icon={CalendarIcon} size="sm">
              Open the plan
            </Button>
          </div>
        </div>
        <div className="st-panel__body">
          <WeekStrip label="The next seven days" days={week} hrefFor={(key) => `/admin/buses/${bus.id}/plan?day=${key}`} />
        </div>
      </section>

      <LayoutEditor
        busId={bus.id}
        busType={bus.busType}
        initialSeats={bus.seats}
        initialDecks={bus.decks}
        aside={
          <>
            <BusDetailsForm
              bus={{
                id: bus.id,
                name: bus.name,
                registration: bus.registration,
                makeModel: bus.makeModel,
                isAc: bus.isAc,
                amenities: bus.amenities,
                isActive: bus.isActive,
              }}
            />
            <PhotoManager busId={bus.id} code={bus.code} initialPhotos={bus.photos} />
            <DeleteBus busId={bus.id} code={bus.code} />
          </>
        }
      />
    </div>
  );
}
