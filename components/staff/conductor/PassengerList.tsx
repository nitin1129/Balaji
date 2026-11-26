import { PhoneIcon, SeatIcon, StaffIcon } from '@/components/icons';
import { GENDERS } from '@/lib/domain/enquiry';
import { busLabel, formatIstDate, formatIstTime, formatPhone } from '@/lib/format';
import type { PassengerLine, PassengerList as List } from '@/lib/server/passengers';
import Badge from '../Badge';
import Button from '../Button';
import EmptyState from '../EmptyState';
import PageHeader from '../PageHeader';
import OfflineReady from './OfflineReady';

/* A trip's passengers in boarding order, one block per boarding stop (its time, city and point),
   each passenger with their seats, who they are, where they get off, the booking code, Paid, and a
   button to call the booking's phone. Read only. The conductor's copy is kept on the phone for the
   road (OfflineReady); admin and the team read the same list online. */

const GENDER_SHORT: Record<string, string> = Object.fromEntries(GENDERS.map((g) => [g.id, g.label.charAt(0)]));

const telOf = (phone: string) => (/^\d{10}$/.test(phone) ? `tel:+91${phone}` : `tel:${phone}`);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Stop = { seq: number; city: string; point: string; at: Date; lines: PassengerLine[] };

function byStop(lines: PassengerLine[]): Stop[] {
  const out: Stop[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (last && last.seq === l.boardSeq) last.lines.push(l);
    else out.push({ seq: l.boardSeq, city: l.city, point: l.point, at: l.at, lines: [l] });
  }
  return out;
}

export default function PassengerList({ list, deskHref, offline = false }: { list: List; deskHref: string; offline?: boolean }) {
  const stops = byStop(list.lines);
  const seats = new Set(list.lines.flatMap((l) => l.seatLabels)).size;
  const { trip } = list;
  return (
    <div className="sf-page pl-page">
      <PageHeader
        title="Passengers"
        description={`${busLabel(trip.busCode)}, ${trip.routeName}, ${formatIstDate(trip.departAt)} at ${formatIstTime(trip.departAt)}`}
        actions={
          <Button href={deskHref} icon={SeatIcon}>
            Trip desk
          </Button>
        }
      />

      {offline ? <OfflineReady savedAt={list.savedAt.toISOString()} /> : null}

      {list.lines.length === 0 ? (
        <section className="st-panel">
          <EmptyState icon={StaffIcon} title="No tickets on this trip yet">
            Passengers show here, by boarding stop, once their seats are paid for.
          </EmptyState>
        </section>
      ) : (
        <>
          <p className="pl-sum">
            {count(list.lines.length, 'passenger')} on {count(seats, 'seat')}, boarding at {count(stops.length, 'stop')}.
          </p>
          {stops.map((s) => (
            <section key={s.seq} className="st-panel pl-stop" aria-labelledby={`pl-stop-${s.seq}`}>
              <header className="pl-stop__head">
                <span className="pl-stop__time">{formatIstTime(s.at)}</span>
                <span className="pl-stop__where">
                  <h2 className="pl-stop__city" id={`pl-stop-${s.seq}`}>
                    {s.city}
                  </h2>
                  {s.point ? <span className="pl-stop__point">{s.point}</span> : null}
                </span>
                <span className="pl-stop__count">{count(s.lines.length, 'boarding', 'boarding')}</span>
              </header>
              <ul className="pl-list">
                {s.lines.map((l, i) => (
                  <li key={`${l.code}-${i}`} className="pl-row">
                    <span className="pl-seats" aria-label={`${l.seatLabels.length === 1 ? 'Seat' : 'Seats'} ${l.seatLabels.join(', ')}`}>
                      {l.seatLabels.map((x) => (
                        <span key={x} className="pl-seat" aria-hidden="true">
                          {x}
                        </span>
                      ))}
                    </span>
                    <span className="pl-who">
                      <span className="pl-name">{l.name}</span>
                      <span className="pl-meta">
                        {l.age},{' '}
                        <abbr title={GENDERS.find((g) => g.id === l.gender)?.label}>{GENDER_SHORT[l.gender] ?? ''}</abbr>, to {l.dropCity}, <span className="pl-code">{l.code}</span>
                      </span>
                    </span>
                    {l.paid ? <Badge tone="success">Paid</Badge> : <Badge tone="warning">To pay</Badge>}
                    <a className="pl-call" href={telOf(l.phone)} aria-label={`Call ${l.name}, ${formatPhone(l.phone)}`}>
                      <PhoneIcon />
                      <span className="pl-call__num" aria-hidden="true">
                        {formatPhone(l.phone)}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
