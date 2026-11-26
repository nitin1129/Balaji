import type { Metadata } from 'next';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { PlusIcon, ScheduleIcon } from '@/components/icons';
import { describeDays, formatClock } from '@/lib/domain/schedule';
import { formatDateKey } from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { listSchedules, type ScheduleRow } from '@/lib/server/schedules';

export const metadata: Metadata = { title: 'Schedules · Bus Radio admin' };

type Show = 'running' | 'ended' | undefined;

const FILTERS: { show: Show; label: string }[] = [
  { show: undefined, label: 'All' },
  { show: 'running', label: 'Running' },
  { show: 'ended', label: 'Ended' },
];

const href = (show: Show) => (show ? `/admin/schedules?show=${show}` : '/admin/schedules');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "1 Dec 2026 to 29 Dec 2026" without repeating the year when it is the same. */
function dates(from: string, to: string): string {
  const a = formatDateKey(from);
  const b = formatDateKey(to);
  return from.slice(0, 4) === to.slice(0, 4) ? `${a.replace(/ \d{4}$/, '')} to ${b}` : `${a} to ${b}`;
}

export default async function SchedulesPage({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  await requireRole('admin');
  const sp = await searchParams;
  const show: Show = sp.show === 'running' || sp.show === 'ended' ? sp.show : undefined;
  const today = istDateKey(new Date());

  const all = await listSchedules();
  const running = (s: ScheduleRow) => s.dateTo >= today;
  const inShow = (s: ScheduleRow, f: Show) => (f === 'running' ? running(s) : f === 'ended' ? !running(s) : true);
  const shown = all.filter((s) => inShow(s, show));

  const status = (s: ScheduleRow) =>
    !running(s) ? (
      <Badge tone="neutral">Ended</Badge>
    ) : s.dateFrom > today ? (
      <Badge tone="info">Starts {formatDateKey(s.dateFrom).replace(/ \d{4}$/, '')}</Badge>
    ) : (
      <Badge tone="success">Running</Badge>
    );

  return (
    <div className="sf-page">
      <PageHeader
        title="Schedules"
        description="Which bus runs which route, when, and who works it. Saving a schedule makes its trips."
        actions={
          <Button href="/admin/schedules/new" variant="primary" icon={PlusIcon}>
            Allocate a bus
          </Button>
        }
      />

      <div className="sf-toolbar">
        <nav className="sf-chips" aria-label="Show">
          {FILTERS.map((f) => (
            <a key={f.label} className="sf-chip" href={href(f.show)} aria-current={f.show === show ? 'page' : undefined}>
              {f.label}
              <span className="sf-chip__count">{all.filter((s) => inShow(s, f.show)).length}</span>
            </a>
          ))}
        </nav>
        <Button href="/admin/trips" variant="ghost" size="sm">
          See trips by day
        </Button>
      </div>

      <section className="st-panel sf-list" aria-label="Schedules">
        <p className="sr-only" role="status">{`${plural(shown.length, 'schedule')} shown`}</p>
        <DataTable<ScheduleRow>
          caption="Schedules"
          className="sf-table sch-table"
          rows={shown}
          rowKey={(s) => s.id}
          rowHref={(s) => `/admin/schedules/${s.id}`}
          empty={
            all.length === 0 ? (
              <EmptyState
                icon={ScheduleIcon}
                title="No schedules yet"
                action={
                  <Button href="/admin/schedules/new" variant="primary" icon={PlusIcon}>
                    Allocate a bus
                  </Button>
                }
              >
                Put a bus on a route at a time of day, pick its driver and conductor, and its trips are made for the dates you choose.
              </EmptyState>
            ) : (
              <EmptyState icon={ScheduleIcon} title={show === 'ended' ? 'No schedule has ended' : 'No schedule is running'}>
                {show === 'ended' ? 'A schedule ends after its last day. It then shows here.' : 'Extend a schedule’s last day from its page to keep it running.'}
              </EmptyState>
            )
          }
          columns={[
            {
              key: 'bus',
              header: 'Bus and route',
              primary: true,
              className: 'sf-c-name',
              cell: (s) => (
                <span className="sch-name">
                  <a className="sch-name__bus" href={`/admin/schedules/${s.id}`}>
                    {s.busCode}
                  </a>
                  <span className="sch-name__route">{s.routeName}</span>
                </span>
              ),
            },
            {
              key: 'when', col: 'time',
              header: 'Departs',
              className: 'sch-c-when',
              cell: (s) => (
                <span className="sch-when">
                  <span className="sch-when__time">{formatClock(s.departTime)}</span>
                  <span className="sch-when__days">{describeDays(s.weekdays)}</span>
                </span>
              ),
            },
            { key: 'dates', col: 'range', header: 'Dates', className: 'sch-c-dates', cell: (s) => <span className="sch-num">{dates(s.dateFrom, s.dateTo)}</span> },
            {
              key: 'crew',
              header: 'Crew',
              className: 'sch-c-crew',
              cell: (s) => (
                <span className="sch-crew-cell">
                  <span>{s.driverName ?? <span className="sf-none">No driver</span>}</span>
                  <span className="sch-crew-cell__more">{[s.conductorName, s.cleanerName].filter(Boolean).join(', ') || 'No conductor'}</span>
                </span>
              ),
            },
            {
              key: 'ahead', col: 'num',
              header: 'Trips ahead',
              align: 'end',
              className: 'sch-c-ahead',
              cell: (s) => <span className="sch-num">{s.tripsAhead > 0 ? plural(s.tripsAhead, 'trip') : 'None'}</span>,
            },
            { key: 'status', col: 'status', header: 'Status', className: 'sf-c-status', cell: status },
          ]}
        />
      </section>
    </div>
  );
}
