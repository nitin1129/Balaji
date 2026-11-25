import { formatRupees } from '@/lib/format';
import type { TripDesk } from '@/lib/server/desk';

/* The desk's figures for the part being sold: what is booked, on hold, still free, kept for the
   conductor and waiting on him, and the trip's takings. A plain row of label and number pairs. */

/** `takingsPaise` is null for the ticket team (the server never sends it): no Takings figure then. */
export default function DeskCounts({ counts, takingsPaise }: { counts: TripDesk['counts']; takingsPaise: number | null }) {
  const items: { key: string; label: string; value: string; tone?: 'warn' | 'free' }[] = [
    { key: 'free', label: 'Free', value: String(counts.free), tone: 'free' },
    { key: 'booked', label: 'Booked', value: String(counts.booked) },
    { key: 'held', label: 'On hold', value: String(counts.held), tone: counts.held ? 'warn' : undefined },
    { key: 'quota', label: 'Quota', value: String(counts.quota) },
  ];
  if (counts.requests) items.push({ key: 'requests', label: 'For the conductor', value: String(counts.requests), tone: 'warn' });
  if (takingsPaise !== null) items.push({ key: 'takings', label: 'Takings', value: formatRupees(takingsPaise) });
  return (
    <dl className="dk-counts" aria-label="Seats for this part">
      {items.map((i) => (
        <div key={i.key} className="dk-count" data-tone={i.tone}>
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
