import { ChatIcon } from '@/components/chat/icons';
import { PhoneIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, formatPhone } from '@/lib/format';
import type { QueueItem } from '@/lib/server/enquiry-queue';
import type { AgentTrip } from '@/lib/server/agents';
import { tripChatHref } from '@/lib/domain/chat';
import Badge from '../Badge';
import Button from '../Button';
import ClaimButton from '../queue/ClaimButton';
import Countdown from './Countdown';

/* The agent's lists, in the queue's row style: new enquiries for their city (with the countdown to
   the team and Claim), their own by stage, and trips with seats free and the conductor to call. */

const STAGE: Record<string, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' }> = {
  claimed: { label: 'Yours: ask the conductor', tone: 'warning' },
  seats_held: { label: 'Seats held', tone: 'info' },
  payment_check: { label: 'Payment being checked', tone: 'info' },
  ticketed: { label: 'Ticketed', tone: 'success' },
};

export const telOf = (phone: string) => (/^\d{10}$/.test(phone) ? `tel:+91${phone}` : `tel:${phone}`);

function When({ q }: { q: QueueItem }) {
  return (
    <div className="qu-when">
      <span className="qu-when__time">{formatIstTime(q.boardAt)}</span>
      <span className="qu-when__date">{formatIstDate(q.boardAt)}</span>
      {q.urgent ? <Badge tone="danger">Soon</Badge> : null}
    </div>
  );
}

function What({ q }: { q: QueueItem }) {
  return (
    <div className="qu-what">
      <a className="qu-what__route" href={`/agent/enquiries/${q.id}`}>
        {q.fromCity} to {q.toCity}
      </a>
      <span className="qu-what__who">
        {q.passengers === 1 ? '1 passenger' : `${q.passengers} passengers`}, {q.busCode}
      </span>
      <span className="qu-seats" aria-label={`Seats ${q.seats.join(', ')}`}>
        {q.seats.map((s) => (
          <span key={s} className="qu-seat" aria-hidden="true">
            {s}
          </span>
        ))}
      </span>
    </div>
  );
}

export function OpenEnquiries({ items, now }: { items: QueueItem[]; now: Date }) {
  return (
    <ul className="qu-list">
      {items.map((q) => (
        <li key={q.id} className="qu-row" data-urgent={q.urgent || undefined}>
          <When q={q} />
          <What q={q} />
          <div className="qu-state">
            <Badge tone="warning">New</Badge>
            <Countdown until={q.teamAt.toISOString()} from={now.toISOString()} />
          </div>
          <div className="qu-go">
            <ClaimButton id={q.id} label={`${q.fromCity} to ${q.toCity}`} verb="Claim" primary />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MyEnquiries({ items }: { items: QueueItem[] }) {
  return (
    <ul className="qu-list">
      {items.map((q) => {
        const stage = STAGE[q.status] ?? { label: q.status, tone: 'neutral' as const };
        return (
          <li key={q.id} className="qu-row" data-urgent={q.urgent || undefined}>
            <When q={q} />
            <What q={q} />
            <div className="qu-state">
              <Badge tone={stage.tone}>{stage.label}</Badge>
              <span className="qu-state__by">{q.customerName}</span>
            </div>
            <div className="qu-go">
              <Button size="sm" variant="secondary" href={`/agent/enquiries/${q.id}`}>
                Open<span className="sr-only">, {q.fromCity} to {q.toCity}</span>
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function TripRows({ trips, city }: { trips: AgentTrip[]; city: string | null }) {
  const lower = city?.toLowerCase();
  return (
    <ul className="ag-trips">
      {trips.map((t) => {
        const mine = lower ? t.cities.some((c) => c.toLowerCase() === lower) : false;
        return (
          <li key={t.tripId} className="ag-trip" data-mine={mine || undefined}>
            <span className="ag-trip__time">{formatIstTime(t.departAt)}</span>
            <span className="ag-trip__what">
              <span className="ag-trip__route">{t.routeName}</span>
              <span className="ag-trip__sub">
                {t.busCode}
                {mine ? `, stops in ${city}` : ''}
              </span>
              {t.conductor ? <span className="ag-trip__crew">Conductor {t.conductor.name}</span> : null}
            </span>
            <span className="ag-seats">
              <span className="ag-seats__free" data-none={t.free === 0 || undefined}>
                {t.free === 0 ? 'Full' : `${t.free} free`}
              </span>
              <span className="ag-seats__rest">
                {t.booked} booked, {t.held} held
              </span>
            </span>
            {t.conductor ? (
              <span className="ag-trip__acts">
                {t.conductor.phone ? (
                  <a className="ag-tel" href={telOf(t.conductor.phone)}>
                    <PhoneIcon />
                    {formatPhone(t.conductor.phone)}
                    <span className="sr-only">, call {t.conductor.name}</span>
                  </a>
                ) : null}
                <a
                  className="ag-tel ag-chat"
                  href={tripChatHref(t.tripId)}
                  aria-label={`Chat with ${t.conductor.name}, the conductor`}
                  title="Chat with the conductor"
                >
                  <ChatIcon />
                </a>
              </span>
            ) : (
              <span className="ag-trip__acts ag-trip__none">No conductor assigned yet</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
