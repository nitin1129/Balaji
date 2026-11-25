'use client';

import { useId, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, ClockIcon } from '@/components/icons';
import { formatIstDate, formatIstTime } from '@/lib/format';
import { roleTitle } from '@/lib/roles';
import type { RequestCard as Card } from '@/lib/server/requests';
import Button from '../Button';

/* One seat request: which seat, for whom, the asked part drawn as a line with the free run solid and
   the rest of the way dashed (it needs a second seat), who asked and how long it has waited, and the
   two answers. Decline asks for an optional reason in place; Approve opens the sheet. */

const asDate = (d: Date | string) => (d instanceof Date ? d : new Date(d));

/** "6:12" for a span of milliseconds, never below 0:00. */
function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function waited(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 1) return 'Waiting under a minute';
  if (m < 60) return `Waiting ${m} min`;
  return `Waiting ${Math.floor(m / 60)} h ${m % 60} min`;
}

export type CardView = 'conductor' | 'team';

export default function RequestCard({
  card,
  view,
  now,
  busy,
  bookingHref,
  showTrip = true,
  onApprove,
  onDecline,
}: {
  card: Card;
  /** The trip's conductor sees the time left before the team sees it; admin and the team see how long it has waited. */
  view: CardView;
  /** The clock, ticked by the board (null before the page has mounted). */
  now: number | null;
  busy: boolean;
  bookingHref: string;
  /** The desk already shows the trip: leave it off there. */
  showTrip?: boolean;
  onApprove: () => void;
  onDecline: (reason: string) => Promise<boolean>;
}) {
  const uid = useId();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);

  const escalatesAt = asDate(card.escalatesAt).getTime();
  const expiresAt = asDate(card.expiresAt).getTime();
  const createdAt = asDate(card.createdAt).getTime();
  const boardAt = asDate(card.boardAt);
  const at = now ?? createdAt;
  const holdLeft = expiresAt - at;

  // the line: the asked part's pieces in order, the free run solid, the rest dashed, each as wide as its time
  const timeOf = (seq: number) => asDate(card.stops.find((s) => s.seq === seq)?.at ?? card.boardAt).getTime();
  const pieces = [
    ...card.remainder.map((r) => ({ ...r, kind: 'rest' as const })),
    { ...card.free, kind: 'free' as const },
  ].sort((a, b) => a.fromSeq - b.fromSeq);
  const grow = (p: { fromSeq: number; toSeq: number }) => Math.max(1, Math.round((timeOf(p.toSeq) - timeOf(p.fromSeq)) / 60_000));
  const rest = card.remainder.map((r) => `${r.fromCity} to ${r.toCity}`).join(' and ');

  let timing: { text: string; tone?: 'warn' | 'late' };
  if (view === 'conductor') {
    timing = card.escalated || at >= escalatesAt ? { text: 'The team can answer it too now', tone: 'late' } : { text: `The team sees it in ${clock(escalatesAt - at)}`, tone: escalatesAt - at < 60_000 ? 'warn' : undefined };
  } else {
    timing = { text: waited(at - createdAt), tone: at - createdAt > 15 * 60_000 ? 'late' : undefined };
  }

  async function sendDecline(event: React.FormEvent) {
    event.preventDefault();
    const ok = await onDecline(reason);
    if (ok) {
      setDeclining(false);
      setReason('');
    }
  }

  const titleId = `${uid}-title`;

  return (
    <article className="rq-card" aria-labelledby={titleId} data-escalated={card.escalated || undefined}>
      <header className="rq-card__head">
        <h3 className="rq-card__title" id={titleId}>
          <span className="rq-card__seat">{card.seatLabel}</span>
          <span className="rq-card__who">
            {card.passenger.name}, {card.passenger.age}
          </span>
        </h3>
        <p className="rq-card__timing" data-tone={timing.tone}>
          <ClockIcon />
          <span suppressHydrationWarning>{now === null && view === 'conductor' && !card.escalated ? 'Waiting for you' : timing.text}</span>
        </p>
      </header>

      {showTrip ? (
        <p className="rq-card__trip">
          {card.busCode}, {card.routeName}, boards {card.ask.fromCity} {formatIstTime(boardAt)} {formatIstDate(boardAt)}
        </p>
      ) : null}

      <div className="rq-route">
        <div className="rq-route__bar" aria-hidden="true">
          {pieces.map((p) => (
            <span key={p.fromSeq} className="rq-route__seg" data-kind={p.kind} style={{ flexGrow: grow(p) }} />
          ))}
        </div>
        <div className="rq-route__cities" aria-hidden="true">
          {pieces.map((p, i) => (
            <span key={p.fromSeq} className="rq-route__city" style={{ flexGrow: grow(p) }} data-last={i === pieces.length - 1 || undefined}>
              <span className="rq-route__name">{p.fromCity}</span>
              {i === pieces.length - 1 ? <span className="rq-route__name rq-route__name--end">{p.toCity}</span> : null}
            </span>
          ))}
        </div>
        <p className="rq-route__words">
          <span className="rq-route__free">
            Free {card.free.fromCity} to {card.free.toCity}.
          </span>{' '}
          Needs a second seat for {rest}.
        </p>
      </div>

      <dl className="rq-card__facts">
        <div>
          <dt>Asked by</dt>
          <dd>
            {card.askedBy.name} ({roleTitle(card.askedBy.role).toLowerCase()})
          </dd>
        </div>
        <div>
          <dt>Booking</dt>
          <dd>
            <a className="st-link" href={bookingHref}>
              {card.bookingCode}
            </a>
          </dd>
        </div>
        <div>
          <dt>Hold ends</dt>
          <dd data-tone={now !== null && holdLeft < 5 * 60_000 ? 'warn' : undefined}>{formatIstTime(asDate(card.expiresAt))}</dd>
        </div>
      </dl>

      {declining ? (
        <form className="rq-decline" onSubmit={sendDecline}>
          <label className="st-field__label" htmlFor={`${uid}-reason`}>
            Reason <span className="st-field__opt">Optional, the team sees it</span>
          </label>
          <textarea
            id={`${uid}-reason`}
            ref={reasonRef}
            className="st-input rq-decline__text"
            rows={2}
            maxLength={300}
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Family boarding at Trichy"
          />
          <div className="rq-card__actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setDeclining(false);
                window.setTimeout(() => actionsRef.current?.querySelector('button')?.focus(), 0);
              }}
            >
              Keep it
            </Button>
            <Button type="submit" variant="danger" loading={busy}>
              Decline {card.seatLabel}
            </Button>
          </div>
        </form>
      ) : (
        <div className="rq-card__actions" ref={actionsRef}>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setDeclining(true);
              window.setTimeout(() => reasonRef.current?.focus(), 0);
            }}
          >
            Decline
          </Button>
          <Button variant="primary" icon={CheckIcon} disabled={busy} onClick={onApprove}>
            Approve
          </Button>
        </div>
      )}
      {now !== null && holdLeft <= 0 ? (
        <p className="rq-card__gone" role="status">
          <AlertIcon />
          The hold has run out, so this request has lapsed.
        </p>
      ) : null}
    </article>
  );
}
