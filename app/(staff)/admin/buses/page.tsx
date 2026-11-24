import type { Metadata } from 'next';
import Image from 'next/image';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { BusIcon, ImageIcon, PlusIcon } from '@/components/icons';
import { andMore, nameList } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { listBuses, type BusListItem } from '@/lib/server/buses';

export const metadata: Metadata = { title: 'Buses · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function status(bus: BusListItem) {
  if (!bus.isActive) return <Badge tone="neutral">Out of service</Badge>;
  if (bus.seatCount === 0) return <Badge tone="warning">Needs a layout</Badge>;
  return <Badge tone="success">In service</Badge>;
}

export default async function BusesPage() {
  await requireRole('admin');
  const fleet = await listBuses();

  return (
    <div className="bx-page">
      <PageHeader
        title="Buses"
        description="Each bus with its type, seat layout, photos and usual conductors. Open one to change its layout or photos."
        actions={
          <Button href="/admin/buses/new" variant="primary" icon={PlusIcon}>
            Add a bus
          </Button>
        }
      />

      <section className="st-panel bx-list" aria-label="Fleet">
        <DataTable<BusListItem>
          caption={`Fleet, ${plural(fleet.length, 'bus', 'buses')}`}
          className="bx-table"
          rows={fleet}
          rowKey={(b) => b.id}
          rowHref={(b) => `/admin/buses/${b.id}`}
          empty={
            <EmptyState
              icon={BusIcon}
              title="No buses yet"
              action={
                <Button href="/admin/buses/new" variant="primary" icon={PlusIcon}>
                  Add a bus
                </Button>
              }
            >
              Add a bus with its number, type and size. Its seat layout is drawn for you, and you can change it after.
            </EmptyState>
          }
          columns={[
            {
              key: 'bus',
              header: 'Bus',
              primary: true,
              className: 'bx-c-bus',
              cell: (b) => (
                <span className={`bx-bus${b.isActive ? '' : ' is-off'}`}>
                  <span className="bx-thumb">
                    {b.coverPath ? (
                      <Image src={`/uploads/${b.coverPath}`} alt="" width={72} height={48} />
                    ) : (
                      <ImageIcon />
                    )}
                  </span>
                  <span className="bx-bus__text">
                    <a className="bx-bus__code" href={`/admin/buses/${b.id}`}>
                      {b.code}
                    </a>
                    <span className="bx-bus__name" title={b.name}>
                      {b.name}
                    </span>
                  </span>
                </span>
              ),
            },
            { key: 'type', header: 'Type', className: 'bx-c-type', cell: (b) => b.typeLine },
            { key: 'seats', header: 'Seats', className: 'bx-c-seats', cell: (b) => b.summary },
            {
              key: 'photos', col: 'num',
              header: 'Photos',
              align: 'end',
              className: 'bx-c-photos',
              cell: (b) => (b.photos > 0 ? plural(b.photos, 'photo') : <span className="bx-muted">No photos</span>),
            },
            {
              key: 'conductor', col: 'person',
              header: 'Usual conductors',
              className: 'bx-c-conductor',
              cell: (b) => (b.conductors.length > 0 ? <span title={nameList(b.conductors.map((c) => c.name))}>{andMore(b.conductors.map((c) => c.name))}</span> : <span className="bx-muted">No conductor</span>),
            },
            { key: 'status', col: 'status', header: 'Status', className: 'bx-c-status', cell: status },
            {
              key: 'open', col: 'action',
              header: 'Actions',
              align: 'end',
              className: 'bx-c-open',
              cell: (b) => (
                <Button href={`/admin/buses/${b.id}`} size="sm" variant="ghost">
                  Open<span className="sr-only"> {b.code}</span>
                </Button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
