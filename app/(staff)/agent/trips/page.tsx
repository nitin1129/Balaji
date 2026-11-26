import type { Metadata } from 'next';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { TripRows } from '@/components/staff/agents/AgentInbox';
import { DatePick, DayStrip } from '@/components/staff/agents/TripDayPicker';
import TripMonth, { monthTitle } from '@/components/staff/agents/TripMonth';
import { ArrowLeftIcon, ArrowRightIcon, TripIcon } from '@/components/icons';
import { addDays } from '@/lib/domain/documents';
import { lastSaleDay } from '@/lib/domain/settings';
import { formatIstDate, istDateKey } from '@/lib/format';
import { agentCity, tripDaysForAgents, tripsForAgents } from '@/lib/server/agents';
import { requireRole } from '@/lib/server/guard';
import { getSettings } from '@/lib/server/settings';

export const metadata: Metadata = { title: 'Trips · Bus Radio agent' };

const dayDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 6));
};

/** "2026-11" -> "2026-12" (or back with -1). */
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const STRIP_DAYS = 14;

/**
 * The buses of one day, any day from today to the book-ahead limit: seats free, booked and held, the
 * conductor to call and a chat with them. ?day=2026-12-04 picks the day; ?month=2026-12 shows the
 * month's calendar instead, each day with how many buses leave.
 */
export default async function AgentTrips({ searchParams }: { searchParams: Promise<{ day?: string | string[]; month?: string | string[] }> }) {
  const me = await requireRole('agent');
  const now = new Date();
  const today = istDateKey(now);
  const settings = await getSettings();
  const last = lastSaleDay(now, settings.bookAheadDays);
  const sp = await searchParams;
  const asked = typeof sp.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : null;
  const day = asked && asked >= today && asked <= last ? asked : today;
  const firstMonth = today.slice(0, 7);
  const lastMonth = last.slice(0, 7);
  const month = typeof sp.month === 'string' && /^\d{4}-\d{2}$/.test(sp.month) ? (sp.month < firstMonth ? firstMonth : sp.month > lastMonth ? lastMonth : sp.month) : null;

  const strip = Array.from({ length: STRIP_DAYS }, (_, i) => addDays(today, i)).filter((k) => k <= last);
  if (!strip.includes(day)) strip.push(day);
  const label = (key: string) => (key === today ? 'Today' : key === addDays(today, 1) ? 'Tomorrow' : formatIstDate(dayDate(key)));
  const chips = strip.map((key) => ({ key, label: label(key), href: key === today ? '/agent/trips' : `/agent/trips?day=${key}`, current: !month && key === day }));
  const monthHref = `/agent/trips?month=${(month ?? day).slice(0, 7)}`;
  const dayHref = day === today ? '/agent/trips' : `/agent/trips?day=${day}`;

  return (
    <div className="sf-page">
      <PageHeader title="Trips" description="Every bus on sale, up to the book-ahead limit: seats free, the conductor to call, and a chat with them." />

      <div className="ag-tools">
        <nav className="ag-view" aria-label="View">
          <a href={dayHref} aria-current={month ? undefined : 'page'}>
            Day
          </a>
          <a href={monthHref} aria-current={month ? 'page' : undefined}>
            Month
          </a>
        </nav>
        <DatePick value={day} min={today} max={last} />
      </div>

      {month ? (
        <MonthPanel month={month} today={today} last={last} firstMonth={firstMonth} lastMonth={lastMonth} now={now} />
      ) : (
        <>
          <DayStrip days={chips} />
          <DayPanel day={day} today={today} label={label(day)} now={now} agentId={me.id} />
        </>
      )}
      <p className="ag-limit">You can see trips up to {formatIstDate(dayDate(last))}, the furthest day on sale.</p>
    </div>
  );
}

async function DayPanel({ day, today, label, now, agentId }: { day: string; today: string; label: string; now: Date; agentId: number }) {
  const [trips, city] = await Promise.all([tripsForAgents(day, now), agentCity(agentId)]);
  const near = day === today || day === addDays(today, 1);
  return (
    <section className="st-panel" aria-labelledby="ag-trips-title">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="ag-trips-title">
          {label}
          {near ? `, ${formatIstDate(dayDate(day))}` : ''}
        </h2>
        <p className="st-panel__meta">{trips.length === 0 ? 'No buses' : `${trips.length} ${trips.length === 1 ? 'bus' : 'buses'}`}</p>
      </div>
      {trips.length === 0 ? (
        <EmptyState compact icon={TripIcon} title="No buses on this day">
          Trips show here once Bus Radio schedules them. Try another day, or the month view.
        </EmptyState>
      ) : (
        <TripRows trips={trips} city={city} />
      )}
    </section>
  );
}

async function MonthPanel({ month, today, last, firstMonth, lastMonth, now }: { month: string; today: string; last: string; firstMonth: string; lastMonth: string; now: Date }) {
  const from = `${month}-01`;
  const to = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const counts = await tripDaysForAgents(from < today ? today : from, to > last ? last : to, now);
  const prev = month > firstMonth ? shiftMonth(month, -1) : null;
  const next = month < lastMonth ? shiftMonth(month, 1) : null;
  let total = 0;
  for (const n of counts.values()) total += n;
  return (
    <section className="st-panel" aria-labelledby="ag-month-title">
      <div className="st-panel__head ag-month__head">
        <h2 className="st-panel__title" id="ag-month-title">
          {monthTitle(month)}
        </h2>
        <p className="st-panel__meta">{total === 0 ? 'No buses' : `${total} ${total === 1 ? 'bus' : 'buses'}`}</p>
        <span className="ag-month__nav">
          {prev ? (
            <a className="ag-tel" href={`/agent/trips?month=${prev}`}>
              <ArrowLeftIcon aria-hidden="true" />
              <span className="sr-only">{monthTitle(prev)}</span>
            </a>
          ) : null}
          {next ? (
            <a className="ag-tel" href={`/agent/trips?month=${next}`}>
              <ArrowRightIcon aria-hidden="true" />
              <span className="sr-only">{monthTitle(next)}</span>
            </a>
          ) : null}
        </span>
      </div>
      <TripMonth month={month} counts={counts} today={today} last={last} />
    </section>
  );
}
