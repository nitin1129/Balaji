'use client';

import { inr } from '@/lib/domain/seat-pick';
import { CloseIcon } from './icons';
import type { PickerSeat, PointOption } from './trip-types';

export type SummaryAction = { label: string; onClick: () => void; disabled?: boolean; hint?: string } | null;

/** The total of the picked seats in paise, and whether any of them has no fare yet. */
export function totalOf(seats: PickerSeat[]): { paise: number; unpriced: number } {
  let paise = 0;
  let unpriced = 0;
  for (const s of seats) {
    if (s.farePaise === null) unpriced++;
    else paise += s.farePaise;
  }
  return { paise, unpriced };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The choice so far, beside the map on wide screens and under it on phones: each picked seat with
 * its price (and "Conductor decides" for one free only part of the way), the boarding and drop
 * points with their times, the total, and the step's next action.
 */
export default function PriceSummary({
  seats,
  board,
  drop,
  surchargeNote,
  action,
  onRemove,
}: {
  seats: PickerSeat[];
  board: PointOption | null;
  drop: PointOption | null;
  surchargeNote: string | null;
  action: SummaryAction;
  onRemove: (seat: PickerSeat) => void;
}) {
  const total = totalOf(seats);

  return (
    <section className="bk-sum" aria-labelledby="bk-sum-title">
      <h2 className="bk-sum__title" id="bk-sum-title">
        Your trip
      </h2>

      <dl className="bk-sum__points">
        <div>
          <dt>Boarding</dt>
          <dd>
            {board ? (
              <>
                <span className="bk-sum__time">{board.time}</span> {board.point}, {board.city}
              </>
            ) : (
              'Not chosen yet'
            )}
          </dd>
        </div>
        <div>
          <dt>Drop</dt>
          <dd>
            {drop ? (
              <>
                <span className="bk-sum__time">{drop.time}</span> {drop.point}, {drop.city}
              </>
            ) : (
              'Not chosen yet'
            )}
          </dd>
        </div>
      </dl>

      {seats.length === 0 ? (
        <p className="bk-sum__empty">No seats picked yet. Tap a seat on the map; its price is on it.</p>
      ) : (
        <ul className="bk-sum__seats" aria-label={`Picked seats, ${plural(seats.length, 'seat')}`}>
          {seats.map((s) => (
            <li key={s.label} className="bk-sum__seat">
              <span className="bk-sum__label">{s.label}</span>
              <span className="bk-sum__what">
                {s.classLabel}
                {s.note ? (
                  <span className="bk-sum__ask">
                    {s.note}, conductor decides
                  </span>
                ) : null}
              </span>
              <span className="bk-sum__price">
                {s.price ?? 'Fare on request'}
                {s.note && s.price ? <span className="bk-sum__if">(if the conductor agrees)</span> : null}
              </span>
              <button type="button" className="bk-sum__x" onClick={() => onRemove(s)} aria-label={`Remove ${s.label}`}>
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="bk-sum__total">
        <span className="bk-sum__total-k">
          Total
          {seats.length ? <span className="bk-sum__count"> for {plural(seats.length, 'seat')}</span> : null}
        </span>
        <span className="bk-sum__total-v">{inr(total.paise)}</span>
      </div>
      {total.unpriced ? <p className="bk-sum__fine">{plural(total.unpriced, 'seat')} without a fare yet: our team will tell you.</p> : null}
      {surchargeNote && seats.length ? <p className="bk-sum__fine">{surchargeNote}</p> : null}
      <p className="bk-sum__fine">You pay nothing here. Our team confirms the seats and the fare after your enquiry.</p>

      {action ? (
        <div className="bk-sum__act">
          <button type="button" className="bk-btn bk-sum__go" onClick={action.onClick} aria-disabled={action.disabled || undefined} aria-describedby={action.hint ? 'bk-sum-hint' : undefined}>
            {action.label}
          </button>
          {action.hint ? (
            <p className="bk-sum__hint" id="bk-sum-hint">
              {action.hint}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
