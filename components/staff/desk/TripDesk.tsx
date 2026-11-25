'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { AlertIcon, PhoneIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, formatPhone } from '@/lib/format';
import type { DeskSeat, TripDesk as Desk } from '@/lib/server/desk';
import Badge from '../Badge';
import PageHeader from '../PageHeader';
import { toast } from '../Toast';
import type { AgentOption } from './AgentPicker';
import BookPanel, { type DeskPrefill } from './BookPanel';
import DeskCounts from './DeskCounts';
import DeskSeatMap, { stopName, type Inspect } from './DeskSeatMap';
import type { PassengerDraft, PickedRow } from './PassengerRows';

export type { DeskPrefill };

/* One trip's desk, the same under /admin, /team and /conductor: the trip (route, times, crew), where
   the passengers board and get off, the counts for that part, the seat map, and the booking panel.
   Changing the stops reads the desk again for that part (a link that can be shared); seats already
   picked stay picked while they can still be sold. */

const CLASS_WORDS = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' } as const;
const GENDER_OK = new Set(['female', 'male', 'other']);

const blank = (p?: { name: string; age: number | string; gender: string }): PassengerDraft => ({
  name: p?.name ?? '',
  age: p ? String(p.age) : '',
  gender: p && GENDER_OK.has(p.gender) ? (p.gender as PassengerDraft['gender']) : '',
});

function rowFor(seat: DeskSeat, passenger: PassengerDraft, name: (seq: number) => string, send = false): PickedRow {
  return {
    label: seat.label,
    classWords: CLASS_WORDS[seat.seatClass],
    farePaise: seat.farePaise,
    partly:
      seat.state === 'partly' && seat.freeFromSeq !== undefined && seat.freeToSeq !== undefined
        ? { fromCity: name(seat.freeFromSeq), toCity: name(seat.freeToSeq), fromSeq: seat.freeFromSeq, toSeq: seat.freeToSeq }
        : null,
    sendToConductor: send,
    passenger,
  };
}

export default function TripDesk({
  desk,
  area,
  agents,
  prefill,
}: {
  desk: Desk;
  area: 'admin' | 'team' | 'conductor';
  agents: AgentOption[];
  /**
   * Seats and passengers to start with (an enquiry being turned into a booking). Pages, Task 5's
   * enquiry desk included, render the desk through DeskPage, which takes `prefill` and passes it here
   * after the sweep and the role-scoped read; nothing should render TripDesk directly.
   */
  prefill?: DeskPrefill;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const [moving, startMove] = useTransition();
  const [inspect, setInspect] = useState<Inspect>(null);
  const [phase, setPhase] = useState<'form' | 'held' | 'done'>('form');
  const { trip, bus, stops, seats, viewer } = desk;
  const bySeat = useMemo(() => new Map(seats.map((s) => [s.label, s])), [seats]);
  const name = useCallback((seq: number) => stopName(stops, seq), [stops]);

  const [rows, setRows] = useState<PickedRow[]>(() =>
    (prefill?.seats ?? [])
      .map((l) => bySeat.get(l.toUpperCase()))
      .filter((s): s is DeskSeat => Boolean(s?.sellable))
      .slice(0, desk.staffMaxSeats)
      .map((s, i) => rowFor(s, blank(prefill?.passengers?.[i]), name)),
  );

  // the rows as they are now, for the effect below (which must not run again on every keystroke)
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  // the desk was read again (another part, or after a sale): keep picks that can still be sold, with their new fare
  useEffect(() => {
    const current = rowsRef.current;
    const gone: string[] = [];
    const sameRun = (a: PickedRow['partly'], b: PickedRow['partly']) => (a === null ? b === null : b !== null && a.fromSeq === b.fromSeq && a.toSeq === b.toSeq);
    const next = current.flatMap((r) => {
      const s = bySeat.get(r.label);
      if (!s || !s.sellable) {
        gone.push(r.label);
        return [];
      }
      const fresh = rowFor(s, r.passenger, name, r.sendToConductor);
      // a seat that is no longer partly free, or whose free run moved, asks again
      if (!fresh.partly || !sameRun(fresh.partly, r.partly)) fresh.sendToConductor = false;
      return [fresh];
    });
    const changed = gone.length > 0 || next.some((n, i) => n.farePaise !== current[i]?.farePaise || !sameRun(n.partly, current[i]?.partly ?? null) || n.sendToConductor !== current[i]?.sendToConductor);
    if (!changed) return;
    setRows(next);
    if (gone.length) toast(`${gone.join(', ')} can no longer be sold for this part, so ${gone.length === 1 ? 'it was' : 'they were'} taken off.`, 'info');
  }, [bySeat, name]);

  const base = area === 'admin' ? '/admin' : area === 'team' ? '/team' : '/conductor';
  const bookingHref = useCallback((id: number) => `${base}/bookings/${id}`, [base]);
  const partWords = `${name(trip.fromSeq)} to ${name(trip.toSeq)}`;
  const last = stops[stops.length - 1]?.seq ?? 0;

  function movePart(from: number, to: number) {
    if (from >= to) {
      // keep the part a part: move the other end along
      if (from >= last) from = last - 1;
      to = Math.max(to, from + 1);
    }
    const p = new URLSearchParams();
    if (from !== 0) p.set('from', String(from));
    if (to !== last) p.set('to', String(to));
    const qs = p.toString();
    setInspect(null);
    startMove(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  function pick(seat: DeskSeat) {
    if (phase !== 'form') {
      toast('Finish this booking first, or press Sell more seats.', 'info');
      return;
    }
    if (rows.some((r) => r.label === seat.label)) {
      setRows(rows.filter((r) => r.label !== seat.label));
      return;
    }
    if (rows.length >= desk.staffMaxSeats) {
      toast(`One booking can have at most ${desk.staffMaxSeats} ${desk.staffMaxSeats === 1 ? 'seat' : 'seats'}.`, 'info');
      return;
    }
    setRows([...rows, rowFor(seat, blank(prefill?.passengers?.[rows.length]), name)]);
  }

  const refresh = useCallback(() => startMove(() => router.refresh()), [router]);
  const booked = useCallback(() => {
    setRows([]);
    setInspect(null);
    startMove(() => router.refresh());
  }, [router]);

  const statusBadge =
    trip.status === 'cancelled' ? <Badge tone="danger">Cancelled</Badge> : trip.status === 'departed' ? <Badge tone="info">On the road</Badge> : null;

  return (
    <div className="sf-page dk-page" data-has={rows.length > 0 || phase !== 'form' || undefined}>
      <PageHeader
        title={`${bus.code}, ${formatIstTime(trip.departAt)}`}
        description={
          <>
            {trip.routeName}, {formatIstDate(trip.departAt)} {statusBadge}
          </>
        }
      />

      <section className="dk-trip" aria-label="Trip">
        <ol className="dk-rail" aria-label="Stops">
          {stops.map((s) => (
            <li key={s.seq} className="dk-stop" data-in={s.seq >= trip.fromSeq && s.seq <= trip.toSeq ? true : undefined}>
              <span className="dk-stop__time">{formatIstTime(s.at)}</span>
              <span className="dk-stop__city">{s.city}</span>
            </li>
          ))}
        </ol>
        <dl className="dk-crew">
          <div>
            <dt>Conductor</dt>
            <dd>
              {trip.conductor ? (
                <>
                  {trip.conductor.name}
                  {trip.conductor.phone ? (
                    <a className="dk-tel" href={`tel:${trip.conductor.phone}`}>
                      <PhoneIcon />
                      <span>{formatPhone(trip.conductor.phone)}</span>
                    </a>
                  ) : null}
                </>
              ) : (
                'Not set'
              )}
            </dd>
          </div>
          <div>
            <dt>Driver</dt>
            <dd>
              {trip.driver ? (
                <>
                  {trip.driver.name}
                  {trip.driver.phone ? (
                    <a className="dk-tel" href={`tel:${trip.driver.phone}`}>
                      <PhoneIcon />
                      <span>{formatPhone(trip.driver.phone)}</span>
                    </a>
                  ) : null}
                </>
              ) : (
                'Not set'
              )}
            </dd>
          </div>
          <div>
            <dt>Bus</dt>
            <dd>
              {bus.name}, {bus.typeLine}
            </dd>
          </div>
        </dl>
      </section>

      <div className="dk-grid">
        <section className="dk-main" aria-labelledby="dk-part-title" aria-busy={moving || undefined}>
          <h2 className="sr-only" id="dk-part-title">
            Seats from {partWords}
          </h2>
          <div className="dk-part">
            <label className="dk-part__field">
              <span className="st-field__label">Boards at</span>
              <select className="st-select" value={trip.fromSeq} onChange={(e) => movePart(Number(e.target.value), trip.toSeq)} disabled={moving}>
                {stops.slice(0, -1).map((s) => (
                  <option key={s.seq} value={s.seq}>
                    {s.city}, {s.point}, {formatIstTime(s.at)}
                  </option>
                ))}
              </select>
            </label>
            <label className="dk-part__field">
              <span className="st-field__label">Gets off at</span>
              <select className="st-select" value={trip.toSeq} onChange={(e) => movePart(trip.fromSeq, Number(e.target.value))} disabled={moving}>
                {stops.slice(1).map((s) => (
                  <option key={s.seq} value={s.seq} disabled={s.seq <= trip.fromSeq}>
                    {s.city}, {s.point}, {formatIstTime(s.at)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <DeskCounts counts={desk.counts} takingsPaise={desk.takingsPaise} />

          {!viewer.windowOpen && viewer.why ? (
            <p className="dk-closed" role="status">
              <AlertIcon />
              <span>
                {viewer.why}. Seats for {partWords} can’t be sold now.
              </span>
            </p>
          ) : null}

          <DeskSeatMap
            seats={seats}
            decks={bus.decks}
            stops={stops}
            picked={rows.map((r) => r.label)}
            inspect={inspect}
            bookingHref={bookingHref}
            quotaOwner={trip.conductor?.name ?? null}
            canSellQuota={viewer.canSellQuota}
            onPick={pick}
            onInspect={setInspect}
          />
        </section>

        <BookPanel
          tripId={trip.id}
          fromSeq={trip.fromSeq}
          toSeq={trip.toSeq}
          partWords={partWords}
          rows={rows}
          agents={agents}
          canAskConductor={!viewer.canSellQuota}
          windowOpen={viewer.windowOpen}
          maxSeats={desk.staffMaxSeats}
          surcharge={{ percent: trip.surchargePercent, name: trip.surchargeName }}
          prefill={prefill}
          bookingHref={bookingHref}
          onRowsChange={setRows}
          onBooked={booked}
          onRefresh={refresh}
          onPhase={setPhase}
        />
      </div>
    </div>
  );
}
