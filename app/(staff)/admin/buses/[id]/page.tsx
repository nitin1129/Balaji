import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import PageHeader from '@/components/staff/PageHeader';
import BusDetailsForm from '@/components/staff/buses/BusDetailsForm';
import DeleteBus from '@/components/staff/buses/DeleteBus';
import LayoutEditor from '@/components/staff/buses/LayoutEditor';
import PhotoManager from '@/components/staff/buses/PhotoManager';
import { ArrowLeftIcon } from '@/components/icons';
import { currentUser, requireRole } from '@/lib/server/guard';
import { getBus } from '@/lib/server/buses';

/* A bus's page: its header (number, name, type, status), the seat layout editor with its seat
   inspector, and beside them the details form, the photos and, at the foot, deleting the bus.
   Two columns on wide screens, one on phones. */

type Params = { params: Promise<{ id: string }> };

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

  const facts = [bus.registration, bus.makeModel].filter(Boolean).join(', ');

  return (
    <div className="bx-page bp-page">
      <PageHeader
        title={bus.code}
        description={
          <span className="bx-facts">
            <span className="bx-facts__name">{bus.name}</span>{' '}
            <Badge tone="plain">{bus.typeLine}</Badge>{' '}
            {bus.isActive ? <Badge tone="success">In service</Badge> : <Badge tone="neutral">Out of service</Badge>}
            {facts ? <span className="bx-facts__more"> {facts}</span> : null}
          </span>
        }
        actions={
          <Button href="/admin/buses" variant="ghost" icon={ArrowLeftIcon}>
            All buses
          </Button>
        }
      />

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
