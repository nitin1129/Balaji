import BarList from '@/components/staff/dash/BarList';
import DataTable from '@/components/staff/DataTable';
import { dayLabel } from '@/lib/domain/reports';
import { formatIstDate, formatIstTime, formatRupees } from '@/lib/format';
import type {
  AgentRankRow,
  CancellationsReport,
  ChannelReportRow,
  OccupancyReport,
  TakingsReport,
  TeamResponse,
} from '@/lib/server/reports';
import { ColumnChart, PercentLine, StatTile } from './Charts';

/* One view per report tab: the figures that matter as tiles, one chart, then the full table. */

const CHANNEL: Record<ChannelReportRow['channel'], string> = { admin: 'Admin', team: 'Ticket team', conductor: 'Conductors' };
const STATUS_WORD: Record<string, string> = { requested: 'To decide', approved: 'Refund to pay', declined: 'Declined', refunded: 'Refunded' };
/** "18 min", "3 h 5 min", and past two days "4 days 2 h" (578 h reads as nothing). */
const mins = (m: number | null) => {
  if (m === null) return 'None yet';
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  const h = Math.floor(m / 60);
  return `${Math.floor(h / 24)} days ${h % 24} h`;
};
const short = (day: string) => dayLabel(day, true);

function Section({ id, title, meta, children }: { id: string; title: string; meta?: string; children: React.ReactNode }) {
  return (
    <section className="st-panel rp-section" aria-labelledby={id}>
      <div className="st-panel__head">
        <h2 className="st-panel__title" id={id}>
          {title}
        </h2>
        {meta ? <p className="st-panel__meta">{meta}</p> : null}
      </div>
      <div className="st-panel__body">{children}</div>
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="rp-empty">{children}</p>;

export function TakingsView({ r }: { r: TakingsReport }) {
  const t = r.totals;
  return (
    <>
      <dl className="rp-tiles">
        <StatTile label="Takings" value={formatRupees(t.grossPaise)} note={`${t.bookings} ${t.bookings === 1 ? 'booking' : 'bookings'} paid`} />
        <StatTile label="Refunds paid" value={formatRupees(t.refundsPaise)} />
        <StatTile label="Net" value={formatRupees(t.netPaise)} note="Takings less refunds paid" />
      </dl>
      <Section id="rp-days" title="Takings by day" meta="By the day each payment was taken">
        <ColumnChart
          points={r.byDay.map((d) => ({ key: d.day, label: short(d.day), value: d.grossPaise, display: formatRupees(d.grossPaise) }))}
          topDisplay={formatRupees}
          summary={`Takings by day, ${r.byDay.length} days, ${formatRupees(t.grossPaise)} in all.`}
        />
      </Section>
      <div className="rp-pair">
        <Section id="rp-routes" title="By route">
          {r.byRoute.length ? (
            <BarList caption="Takings by route" bars={r.byRoute.map((x) => ({ key: x.routeId, label: x.name, value: x.grossPaise, display: formatRupees(x.grossPaise), note: `${x.bookings} bookings` }))} />
          ) : (
            <Empty>No payments taken in these days.</Empty>
          )}
        </Section>
        <Section id="rp-upi" title="By UPI ID">
          {r.byUpi.length ? (
            <BarList caption="Takings by UPI ID" bars={r.byUpi.map((x) => ({ key: x.upiId ?? 'staff', label: x.vpa, value: x.grossPaise, display: formatRupees(x.grossPaise), note: `${x.bookings} bookings` }))} />
          ) : (
            <Empty>No payments taken in these days.</Empty>
          )}
        </Section>
      </div>
      <Section id="rp-daytable" title="Day by day">
        <div className="rp-scroll">
          <DataTable
            caption="Takings, refunds and net by day"
            rows={[...r.byDay].reverse()}
            rowKey={(d) => d.day}
            columns={[
              { key: 'day', header: 'Day', primary: true, cell: (d) => dayLabel(d.day) },
              { key: 'gross', header: 'Takings', align: 'end', col: 'num', cell: (d) => formatRupees(d.grossPaise) },
              { key: 'ref', header: 'Refunds', align: 'end', col: 'num', cell: (d) => formatRupees(d.refundsPaise) },
              { key: 'net', header: 'Net', align: 'end', col: 'num', cell: (d) => formatRupees(d.grossPaise - d.refundsPaise) },
            ]}
          />
        </div>
      </Section>
    </>
  );
}

export function OccupancyView({ r }: { r: OccupancyReport }) {
  const shown = r.byTrip.slice(0, 200);
  return (
    <>
      <dl className="rp-tiles">
        <StatTile label="Seats filled" value={`${r.overall} %`} note="Seat-stops sold of those on offer" />
        <StatTile label="Trips that left" value={String(r.byTrip.length)} />
      </dl>
      <Section id="rp-occ-days" title="How full, by day" meta="Trips that have left; quota seats included">
        <PercentLine points={r.byDay.map((d) => ({ key: d.day, label: short(d.day), value: d.percent }))} summary={`Seats filled by day, ${r.overall} % over the range.`} />
      </Section>
      <Section id="rp-occ-routes" title="By route">
        {r.byRoute.length ? (
          <BarList caption="Seats filled by route" max={100} bars={r.byRoute.map((x) => ({ key: x.name, label: x.name, value: x.percent, display: `${x.percent} %`, note: `${x.trips} trips` }))} />
        ) : (
          <Empty>No trip left in these days.</Empty>
        )}
      </Section>
      <Section id="rp-occ-trips" title="By trip" meta={r.byTrip.length > shown.length ? `Latest ${shown.length} of ${r.byTrip.length}; the CSV has them all` : undefined}>
        <div className="rp-scroll">
          <DataTable
            caption="Seats filled by trip"
            rows={shown}
            rowKey={(t) => t.tripId}
            empty={<Empty>No trip left in these days.</Empty>}
            columns={[
              { key: 'when', header: 'Left', primary: true, cell: (t) => `${formatIstDate(t.departAt)}, ${formatIstTime(t.departAt)}` },
              { key: 'route', header: 'Route', cell: (t) => t.routeName },
              { key: 'bus', header: 'Bus', col: 'tag', cell: (t) => t.busCode },
              { key: 'sold', header: 'Seats sold', align: 'end', col: 'num', cell: (t) => t.seatsSold },
              { key: 'pct', header: 'Full', align: 'end', col: 'num', cell: (t) => `${t.percent} %` },
            ]}
          />
        </div>
      </Section>
    </>
  );
}

export function ChannelsView({ rows }: { rows: ChannelReportRow[] }) {
  const all = rows.reduce((a, r) => a + r.bookings, 0);
  return (
    <>
      <dl className="rp-tiles">
        {rows.map((r) => (
          <StatTile key={r.channel} label={CHANNEL[r.channel]} value={String(r.bookings)} note={all ? `${Math.round((r.bookings / all) * 100)} % of bookings` : undefined} />
        ))}
      </dl>
      <Section id="rp-ch" title="Takings by who sold">
        {all ? (
          <BarList caption="Takings by channel" bars={rows.map((r) => ({ key: r.channel, label: CHANNEL[r.channel], value: r.grossPaise, display: formatRupees(r.grossPaise), note: `${r.bookings} bookings` }))} />
        ) : (
          <Empty>No payments taken in these days.</Empty>
        )}
      </Section>
      <Section id="rp-ch-t" title="Where bookings came from">
        <div className="rp-scroll">
          <DataTable
            caption="Bookings by channel"
            rows={rows}
            rowKey={(r) => r.channel}
            columns={[
              { key: 'ch', header: 'Sold by', primary: true, cell: (r) => CHANNEL[r.channel] },
              { key: 'n', header: 'Bookings', align: 'end', col: 'num', cell: (r) => r.bookings },
              { key: 'ag', header: 'Via an agent', align: 'end', col: 'num', cell: (r) => r.viaAgent },
              { key: 'enq', header: 'From an enquiry', align: 'end', col: 'num', cell: (r) => r.fromEnquiry },
              { key: 'gross', header: 'Takings', align: 'end', col: 'num', cell: (r) => formatRupees(r.grossPaise) },
            ]}
          />
        </div>
      </Section>
    </>
  );
}

export function AgentsView({ rows }: { rows: AgentRankRow[] }) {
  return (
    <>
      <Section id="rp-ag" title="Top agents by takings">
        {rows.length ? (
          <BarList caption="Agents by takings" bars={rows.slice(0, 10).map((r) => ({ key: r.agentId, label: r.name, value: r.grossPaise, display: formatRupees(r.grossPaise), note: r.city || undefined }))} />
        ) : (
          <Empty>No booking came through an agent in these days.</Empty>
        )}
      </Section>
      <Section id="rp-ag-t" title="Agent ranking">
        <div className="rp-scroll">
          <DataTable
            caption="Agents ranked by takings"
            rows={rows}
            rowKey={(r) => r.agentId}
            empty={<Empty>No booking came through an agent in these days.</Empty>}
            columns={[
              { key: 'rank', header: '#', col: 'action', cell: (r) => rows.indexOf(r) + 1 },
              { key: 'name', header: 'Agent', primary: true, cell: (r) => r.name },
              { key: 'city', header: 'City', cell: (r) => r.city },
              { key: 'n', header: 'Bookings', align: 'end', col: 'num', cell: (r) => r.bookings },
              { key: 'gross', header: 'Takings', align: 'end', col: 'num', cell: (r) => formatRupees(r.grossPaise) },
              { key: 'comm', header: 'Commission', align: 'end', col: 'num', cell: (r) => formatRupees(r.commissionPaise) },
              { key: 'cx', header: 'Cancelled', align: 'end', col: 'num', cell: (r) => r.cancelled },
            ]}
          />
        </div>
      </Section>
    </>
  );
}

export function TeamView({ r }: { r: TeamResponse }) {
  return (
    <>
      <dl className="rp-tiles">
        <StatTile label="Typical response" value={mins(r.medianMin)} note="Median, from reaching the team" />
        <StatTile label="Slowest 1 in 10" value={mins(r.p90Min)} note="90th percentile" />
        <StatTile label="Answered" value={String(r.handled)} note={r.waiting ? `${r.waiting} never picked up by staff` : undefined} />
      </dl>
      <Section id="rp-team" title="By person" meta="Who answered first: a claim or a chat message">
        {r.byPerson.length ? (
          <BarList caption="Enquiries answered by person" bars={r.byPerson.map((p) => ({ key: p.name, label: p.name, value: p.handled, display: `${p.handled} answered`, note: `typically ${mins(p.medianMin)}` }))} />
        ) : (
          <Empty>No enquiry reached the team in these days.</Empty>
        )}
      </Section>
    </>
  );
}

export function CancellationsView({ r }: { r: CancellationsReport }) {
  return (
    <>
      <dl className="rp-tiles">
        <StatTile label="Asked" value={String(r.requested)} />
        <StatTile label="Approved" value={String(r.approved)} />
        <StatTile label="Declined" value={String(r.declined)} />
        <StatTile label="Refunds paid" value={formatRupees(r.refundedPaise)} />
      </dl>
      <Section id="rp-cx-why" title="Reasons given">
        {r.byReason.length ? (
          <BarList caption="Cancellations by reason" bars={r.byReason.map((x) => ({ key: x.reason, label: x.reason, value: x.n, display: String(x.n) }))} />
        ) : (
          <Empty>No cancellation was asked in these days.</Empty>
        )}
      </Section>
      <Section id="rp-cx-t" title="Every cancellation asked">
        <div className="rp-scroll">
          <DataTable
            caption="Cancellations asked in the range"
            rows={r.items.slice(0, 300)}
            rowKey={(i) => `${i.code}-${new Date(i.requestedAt).getTime()}`}
            empty={<Empty>No cancellation was asked in these days.</Empty>}
            columns={[
              { key: 'code', header: 'Booking', primary: true, col: 'tag', cell: (i) => i.code },
              { key: 'at', header: 'Asked', col: 'date', cell: (i) => formatIstDate(new Date(i.requestedAt)) },
              { key: 'st', header: 'Status', col: 'status', cell: (i) => STATUS_WORD[i.status] ?? i.status },
              { key: 'pct', header: 'Tier', align: 'end', col: 'num', cell: (i) => `${i.percent} %` },
              { key: 'ref', header: 'Refund', align: 'end', col: 'num', cell: (i) => formatRupees(i.refundPaise) },
              { key: 'why', header: 'Reason', cell: (i) => i.reason ?? '' },
            ]}
          />
        </div>
      </Section>
    </>
  );
}
