import { PhoneIcon, SeatIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, formatPhone } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import { agentAsks } from '@/lib/server/enquiry-queue';
import Badge from '../Badge';
import Button from '../Button';
import '@/styles/staff/agents.css';

/* "Agent asks" on the conductor's requests page: enquiries an agent has claimed on this conductor's
   trips, with no seats held yet. Agents never hold; the conductor holds the seats at the trip desk,
   choosing the agent as "Referred by". Shows nothing when there are none. */

const telOf = (phone: string) => (/^\d{10}$/.test(phone) ? `tel:+91${phone}` : `tel:${phone}`);

export default async function AgentAsks({ me }: { me: SessionUser }) {
  const now = new Date();
  const asks = await agentAsks(me, now);
  if (asks.length === 0) return null;
  return (
    <section className="st-panel" aria-labelledby="ag-asks-h">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="ag-asks-h">
          Agent asks
        </h2>
        <p className="st-panel__meta">
          {asks.length} {asks.length === 1 ? 'enquiry' : 'enquiries'} waiting for seats. Pick the agent under “Referred by” when you hold.
        </p>
      </div>
      <ul className="qu-list">
        {asks.map((q) => (
          <li key={q.id} className="qu-row" data-urgent={q.urgent || undefined}>
            <div className="qu-when">
              <span className="qu-when__time">{formatIstTime(q.boardAt)}</span>
              <span className="qu-when__date">{formatIstDate(q.boardAt)}</span>
              {q.urgent ? <Badge tone="danger">Soon</Badge> : null}
            </div>
            <div className="qu-what">
              <span className="qu-what__route">
                {q.fromCity} to {q.toCity}
              </span>
              <span className="qu-what__who">
                For agent {q.handler?.name}, {q.passengers === 1 ? '1 passenger' : `${q.passengers} passengers`}
              </span>
              <span className="qu-seats" aria-label={`Seats ${q.seats.join(', ')}`}>
                {q.seats.map((s) => (
                  <span key={s} className="qu-seat" aria-hidden="true">
                    {s}
                  </span>
                ))}
              </span>
            </div>
            <div className="qu-state">
              {q.agentPhone ? (
                <a className="ag-tel" href={telOf(q.agentPhone)}>
                  <PhoneIcon />
                  {formatPhone(q.agentPhone)}
                  <span className="sr-only">, call {q.handler?.name}</span>
                </a>
              ) : null}
            </div>
            <div className="qu-go">
              <Button size="sm" variant="primary" icon={SeatIcon} href={`/conductor/trips/${q.tripId}?from=${q.fromSeq}&to=${q.toSeq}`}>
                Hold these seats<span className="sr-only">, {q.fromCity} to {q.toCity}</span>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
