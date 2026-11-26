import { formatIstDateTime } from '@/lib/format';

/* What happened to a booking, oldest first: held, seats added, confirmed, let go, ran out. Each
   with who did it and when (India time). A run-out hold was Bus Radio's doing, not a person's. */

const WORDS: Record<string, string> = {
  held: 'Seats held',
  confirmed: 'Payment received, ticket issued',
  released: 'Hold let go',
  expired: 'Hold ran out',
  cancelled: 'Cancelled',
  seat_added: 'Seat added',
  request_approved: 'Seat request approved',
  request_declined: 'Seat request declined',
  payment_proof: 'Payment screenshot received',
  payment_rejected: 'Payment screenshot sent back',
};

export type TimelineEvent = { kind: string; text: string | null; at: Date | string; by: string | null };

export default function BookingTimeline({ events }: { events: TimelineEvent[] }) {
  if (events.length === 0) return <p className="bd-muted">Nothing recorded yet.</p>;
  return (
    <ol className="bd-timeline">
      {events.map((e, i) => (
        <li key={i} className="bd-event" data-kind={e.kind}>
          <span className="bd-event__dot" aria-hidden="true" />
          <div className="bd-event__text">
            <p className="bd-event__what">
              {WORDS[e.kind] ?? e.kind}
              {e.text ? <span className="bd-event__note">: {e.text}</span> : null}
            </p>
            <p className="bd-event__meta">
              {formatIstDateTime(new Date(e.at))}, {e.by ?? 'Bus Radio'}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
