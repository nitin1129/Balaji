import { BusIcon } from '@/components/booking/icons';
import { GENDERS } from '@/lib/domain/enquiry';
import { busLabel, formatIstDate, formatIstDateTime, formatIstTime, formatRupees } from '@/lib/format';
import type { TicketView } from '@/lib/server/tickets';

/* The ticket itself, in the bus's livery: a red band with the painted wordmark, then the booking
   code, the route from boarding to drop with times, the passengers with their seats and the facts a
   conductor checks, a torn-off line, and the stub with the QR code ("Show this to the conductor").
   A cancelled ticket carries a CANCELLED stamp and no QR. Wide screens lay the stub to the right,
   phones under; it prints on one page. Server-rendered: no script. */

const genderWord = (g: string) => (GENDERS.find((x) => x.id === g)?.label ?? g).toLowerCase();

/** "8 h", "7 h 30 min", "45 min". */
function duration(from: Date, to: Date): string {
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** The business details printed at the foot: the admin's (Settings, Business details), each only when set. */
export type TicketBusiness = {
  name: string;
  phone: { href: string; text: string } | null;
  email: { href: string; text: string } | null;
  gstin: string | null;
};

export default function TicketCard({ ticket: t, qr, business: biz, now }: { ticket: TicketView; qr: string; business: TicketBusiness; now: Date }) {
  const cancelled = t.status === 'cancelled';
  const seatCount = new Set(t.passengers.flatMap((p) => p.seats)).size;
  return (
    <article className="bk-tkt" data-cancelled={cancelled || undefined} aria-labelledby="bk-tkt-code">
      <header className="bk-tkt__band">
        <span className="bk-tkt__wm" aria-hidden="true">
          Bus Radio
        </span>
        <span className="bk-tkt__kind">{cancelled ? 'Cancelled ticket' : 'Bus ticket'}</span>
        <svg className="bk-tkt__swoosh" viewBox="0 0 400 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path d="M0 24V14C90 2 190 0 280 8s90 10 120 6v10Z" />
        </svg>
      </header>

      <div className="bk-tkt__body">
        <div className="bk-tkt__main">
          <div className="bk-tkt__head">
            <p className="bk-tkt__label">Booking</p>
            <h1 className="bk-tkt__code" id="bk-tkt-code">
              <span className="bk-visually-hidden">{cancelled ? 'Cancelled ticket ' : 'Ticket '}</span>
              {t.code}
            </h1>
            <p className="bk-tkt__route-name">
              {t.trip.busName}, {busLabel(t.trip.busCode)}
            </p>
          </div>

          <div className="bk-tkt__route">
            <div className="bk-tkt__stop">
              <p className="bk-tkt__label">Boarding</p>
              <p className="bk-tkt__time">{formatIstTime(t.board.at)}</p>
              <p className="bk-tkt__date">{formatIstDate(t.board.at)}</p>
              <p className="bk-tkt__city">{t.board.city}</p>
              {t.board.point ? <p className="bk-tkt__point">{t.board.point}</p> : null}
            </div>
            <div className="bk-tkt__way" aria-hidden="true">
              <span className="bk-tkt__rail" />
              <span className="bk-tkt__bus">
                <BusIcon />
              </span>
              <span className="bk-tkt__dur">{duration(t.board.at, t.drop.at)}</span>
            </div>
            <div className="bk-tkt__stop bk-tkt__stop--end">
              <p className="bk-tkt__label">Drop</p>
              <p className="bk-tkt__time">{formatIstTime(t.drop.at)}</p>
              <p className="bk-tkt__date">{formatIstDate(t.drop.at)}</p>
              <p className="bk-tkt__city">{t.drop.city}</p>
              {t.drop.point ? <p className="bk-tkt__point">{t.drop.point}</p> : null}
            </div>
          </div>

          <section className="bk-tkt__people" aria-labelledby="bk-tkt-people">
            <h2 className="bk-tkt__label" id="bk-tkt-people">
              {t.passengers.length === 1 ? 'Passenger' : `${t.passengers.length} passengers`}, {seatCount === 1 ? '1 seat' : `${seatCount} seats`}
            </h2>
            <ul className="bk-tkt__list">
              {t.passengers.map((p, i) => (
                <li key={i} className="bk-tkt__person">
                  <span className="bk-tkt__who">
                    <span className="bk-tkt__name">{p.name}</span>
                    <span className="bk-tkt__meta">
                      {p.age}, {genderWord(p.gender)}
                    </span>
                  </span>
                  <span className="bk-tkt__seats">
                    <span className="bk-visually-hidden">{p.seats.length === 1 ? 'Seat ' : 'Seats '}</span>
                    {p.seats.map((s) => (
                      <span key={s} className="bk-tkt__seat">
                        {s}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <dl className="bk-tkt__facts">
            <div>
              <dt>Paid</dt>
              <dd>{formatRupees(t.totalPaise)}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{t.phoneMasked}</dd>
            </div>
            <div>
              <dt>Route</dt>
              <dd>{t.trip.routeName}</dd>
            </div>
            {t.issuedAt ? (
              <div>
                <dt>Issued</dt>
                <dd>{formatIstDateTime(t.issuedAt, now)}</dd>
              </div>
            ) : null}
          </dl>
        </div>

        <div className="bk-tkt__tear" aria-hidden="true" />

        <div className="bk-tkt__stub">
          {cancelled ? (
            <div className="bk-tkt__void">
              <p className="bk-tkt__void-t">Not valid for travel</p>
              <p className="bk-tkt__void-x">This booking was cancelled. For a refund or a new seat, call us.</p>
            </div>
          ) : (
            <>
              {/* the svg is ours, drawn by lib/server/qr.ts from the ticket link: no user text inside */}
              <div className="bk-tkt__qr" dangerouslySetInnerHTML={{ __html: qr }} />
              <p className="bk-tkt__show">Show this to the conductor</p>
              <p className="bk-tkt__or">or tell them the code {t.code}</p>
            </>
          )}
        </div>
      </div>

      <footer className="bk-tkt__foot">
        <p className="bk-tkt__biz">{biz.name}</p>
        {biz.phone || biz.email || biz.gstin ? (
          <p className="bk-tkt__ways">
            {biz.phone ? (
              <a href={biz.phone.href}>
                <span className="bk-visually-hidden">Call </span>
                {biz.phone.text}
              </a>
            ) : null}
            {biz.email ? (
              <a href={biz.email.href}>
                <span className="bk-visually-hidden">Write to </span>
                {biz.email.text}
              </a>
            ) : null}
            {biz.gstin ? <span>GSTIN {biz.gstin}</span> : null}
          </p>
        ) : null}
      </footer>

      {cancelled ? (
        <p className="bk-tkt__stamp" aria-hidden="true">
          Cancelled
        </p>
      ) : null}
    </article>
  );
}
