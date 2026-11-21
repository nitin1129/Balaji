import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SeatMap from '@/components/seatmap/SeatMap';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import PageHeader from '@/components/staff/PageHeader';
import { ArrowLeftIcon } from '@/components/icons';
import { seatSummary } from '@/lib/domain/layout';
import { requireRole } from '@/lib/server/guard';
import { getBus } from '@/lib/server/buses';

/* A bus's page. For now its header and its seat layout, read-only; the details form, the layout
   editor and photos come with the next step and replace this. */

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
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
    <div className="bx-page">
      <PageHeader
        title={bus.code}
        description={
          <span className="bx-facts">
            <span className="bx-facts__name">{bus.name}</span>{' '}
            <Badge tone="plain">{bus.typeLine}</Badge>{' '}
            {bus.isActive ? <Badge tone="success">In service</Badge> : <Badge tone="neutral">Out of service</Badge>}
            {facts ? <span> {facts}</span> : null}
          </span>
        }
        actions={
          <Button href="/admin/buses" variant="ghost" icon={ArrowLeftIcon}>
            All buses
          </Button>
        }
      />

      <section className="st-panel" aria-labelledby="bx-h-layout">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="bx-h-layout">
            Seat layout
          </h2>
          <p className="st-panel__meta">{seatSummary(bus.seats)}</p>
        </div>
        <div className="st-panel__body">
          <SeatMap seats={bus.seats} decks={bus.decks} mode="view" />
          <p className="bx-muted bx-soon">Editing the layout, details and photos comes next.</p>
        </div>
      </section>
    </div>
  );
}
