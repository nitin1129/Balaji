'use client';

import { GENDERS, type Gender } from '@/lib/domain/enquiry';
import { formatRupees } from '@/lib/format';
import { Field } from '../Field';

/* One row per picked seat: the seat and its fare, then who sits in it (name, age, gender). A seat
   that is free for only part of the way says so, and staff choose to send it to the conductor (or
   drop it); nothing is sent until they do. The trip's own conductor decides at once instead: the row
   asks him for a second seat for the rest of the way (one seat may cover a rest in two pieces). A
   refusal that names a seat shows on that seat's row. */

export type PassengerDraft = { name: string; age: string; gender: Gender | '' };

export type PickedRow = {
  label: string;
  classWords: string;
  farePaise: number | null;
  /** Free for only part of the way: the cities and stop positions shown. */
  partly: { fromCity: string; toCity: string; fromSeq: number; toSeq: number } | null;
  /** Staff chose "Send to the conductor" for this partly free seat. */
  sendToConductor: boolean;
  /**
   * The trip's own conductor on a partly free seat: the seat he gives for each piece of the rest of
   * the way ('' while none is chosen). Empty for everyone else.
   */
  second: { fromSeq: number; toSeq: number; fromCity: string; toCity: string; label: string }[];
  passenger: PassengerDraft;
};

export default function PassengerRows({
  rows,
  errors,
  canAskConductor,
  disabled,
  onChange,
  onSend,
  onRemove,
  secondOptions,
  onSecond,
  fareFor,
}: {
  rows: PickedRow[];
  /** `passenger.<i>.name|age|gender`, and `seat.<label>` for a seat's own refusal. */
  errors: Record<string, string>;
  /** Admin and the team send partly free seats to the conductor; the trip's own conductor decides himself. */
  canAskConductor: boolean;
  disabled: boolean;
  onChange: (index: number, passenger: PassengerDraft) => void;
  onSend: (label: string, send: boolean) => void;
  onRemove: (label: string) => void;
  /** The seats the conductor may give for a piece of the rest of the way (free for all of it). */
  secondOptions?: (fromSeq: number, toSeq: number, own: string) => { label: string; classWords: string }[];
  onSecond?: (label: string, piece: number, seat: string) => void;
  /** What the row costs: its seat's fare, or the dearer of its seats when the conductor gives a second one. */
  fareFor?: (row: PickedRow) => number | null;
}) {
  return (
    <ol className="dk-rows">
      {rows.map((r, i) => {
        const seatError = errors[`seat.${r.label}`];
        const seatErrorId = `dk-seat-${r.label}-error`;
        // the row's controls point at the seat's refusal too, so it is heard from any of them
        const withSeat = (describedBy?: string) => [describedBy, seatError ? seatErrorId : ''].filter(Boolean).join(' ') || undefined;
        return (
          <li key={r.label} className="dk-row" data-invalid={seatError ? true : undefined}>
            <div className="dk-row__head">
              <span className="dk-row__seat">{r.label}</span>
              <span className="dk-row__class">{r.classWords}</span>
              <span className="dk-row__fare">{(fareFor ? fareFor(r) : r.farePaise) !== null ? formatRupees((fareFor ? fareFor(r) : r.farePaise)!) : 'No fare'}</span>
              <button type="button" className="st-link dk-row__remove" onClick={() => onRemove(r.label)} disabled={disabled} aria-describedby={withSeat()}>
                Remove<span className="sr-only"> {r.label}</span>
              </button>
            </div>

            {r.partly ? (
              <div className="dk-row__partly">
                <p>
                  Free from {r.partly.fromCity} to {r.partly.toCity} only.
                  {canAskConductor ? ' The conductor decides on the rest of the way.' : ' Give a second seat for the rest of the way. The passenger pays one fare, for the dearer seat.'}
                </p>
                {!canAskConductor && r.second.length ? (
                  <div className="dk-second">
                    {r.second.map((piece, k) => {
                      const options = secondOptions?.(piece.fromSeq, piece.toSeq, r.label) ?? [];
                      const id = `dk-second-${r.label}-${k}`;
                      return (
                        <label key={piece.fromSeq} className="dk-second__field" htmlFor={id}>
                          <span className="st-field__label">
                            Seat for {piece.fromCity} to {piece.toCity}
                          </span>
                          <select
                            id={id}
                            className="st-select"
                            value={piece.label}
                            disabled={disabled}
                            aria-describedby={withSeat()}
                            onChange={(e) => onSecond?.(r.label, k, e.target.value)}
                          >
                            <option value="">{options.length ? 'Pick a seat' : 'No seat is free for this part'}</option>
                            {options.map((o) => (
                              <option key={o.label} value={o.label}>
                                {o.label}, {o.classWords}
                              </option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                ) : null}
                {canAskConductor ? (
                  <label className="dk-check">
                    <input
                      type="checkbox"
                      checked={r.sendToConductor}
                      disabled={disabled}
                      aria-describedby={withSeat()}
                      onChange={(e) => onSend(r.label, e.target.checked)}
                    />
                    <span>Send to the conductor</span>
                  </label>
                ) : null}
              </div>
            ) : null}

            {seatError ? (
              <p className="st-field__error dk-row__error" id={seatErrorId} tabIndex={-1} role="alert">
                {seatError}
              </p>
            ) : null}

            <div className="dk-row__fields">
              <Field id={`dk-p${i}-name`} label="Name" error={errors[`passenger.${i}.name`]}>
                {(control) => (
                  <input
                    {...control}
                    aria-describedby={withSeat(control['aria-describedby'])}
                    className="st-input"
                    autoComplete="off"
                    maxLength={80}
                    value={r.passenger.name}
                    disabled={disabled}
                    onChange={(e) => onChange(i, { ...r.passenger, name: e.target.value })}
                  />
                )}
              </Field>
              <Field id={`dk-p${i}-age`} label="Age" error={errors[`passenger.${i}.age`]}>
                {(control) => (
                  <input
                    {...control}
                    aria-describedby={withSeat(control['aria-describedby'])}
                    className="st-input dk-age"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={3}
                    value={r.passenger.age}
                    disabled={disabled}
                    onChange={(e) => onChange(i, { ...r.passenger, age: e.target.value.replace(/\D/g, '') })}
                  />
                )}
              </Field>
              <fieldset className="st-field dk-gender" aria-describedby={errors[`passenger.${i}.gender`] ? `dk-p${i}-gender-error` : undefined}>
                <legend className="st-field__label">Gender</legend>
                <div className="st-seg">
                  {GENDERS.map((g) => (
                    <label className="st-seg__opt" key={g.id}>
                      <input
                        className="st-seg__input"
                        type="radio"
                        name={`dk-p${i}-gender`}
                        id={g.id === GENDERS[0].id ? `dk-p${i}-gender` : undefined}
                        value={g.id}
                        checked={r.passenger.gender === g.id}
                        disabled={disabled}
                        onChange={() => onChange(i, { ...r.passenger, gender: g.id })}
                      />
                      <span className="st-seg__label">{g.label}</span>
                    </label>
                  ))}
                </div>
                {errors[`passenger.${i}.gender`] ? (
                  <p className="st-field__error" id={`dk-p${i}-gender-error`}>
                    {errors[`passenger.${i}.gender`]}
                  </p>
                ) : null}
              </fieldset>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
