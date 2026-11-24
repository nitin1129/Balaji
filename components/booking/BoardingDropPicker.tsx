'use client';

import { FromIcon, ToIcon } from './icons';
import type { PointOption } from './trip-types';

function PointList({
  name,
  legend,
  icon,
  options,
  value,
  disabled,
  onChange,
}: {
  name: string;
  legend: string;
  icon: React.ReactNode;
  options: PointOption[];
  value: number;
  disabled: boolean;
  onChange: (seq: number) => void;
}) {
  return (
    <fieldset className="bk-pts__set">
      <legend className="bk-pts__legend">
        {icon}
        {legend}
      </legend>
      <ul className="bk-pts__list">
        {options.map((o) => {
          const id = `bk-${name}-${o.seq}`;
          return (
            <li key={o.seq}>
              <label className="bk-pts__opt" htmlFor={id}>
                <input
                  className="bk-pts__radio"
                  type="radio"
                  id={id}
                  name={name}
                  value={o.seq}
                  checked={o.seq === value}
                  // while the map is being worked out again, a second change waits (focus stays put)
                  onChange={() => (disabled ? undefined : onChange(o.seq))}
                />
                <span className="bk-pts__time">{o.time}</span>
                <span className="bk-pts__where">
                  <span className="bk-pts__point">{o.point}</span>
                  <span className="bk-pts__city">
                    {o.city}, {o.day}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/**
 * Step 2: where the customer gets on and off, each a stop of the bus in their city, with the India
 * time the bus is there. Changing one changes the part of the route the seats and fares are for, so
 * the map is worked out again (and a picked seat that is no longer free comes off, with a note).
 */
export default function BoardingDropPicker({
  board,
  drop,
  fromSeq,
  toSeq,
  pending,
  onChange,
}: {
  board: PointOption[];
  drop: PointOption[];
  fromSeq: number;
  toSeq: number;
  pending: boolean;
  onChange: (which: 'from' | 'to', seq: number) => void;
}) {
  return (
    <div className="bk-pts" aria-busy={pending || undefined}>
      <PointList name="board" legend="Boarding point" icon={<FromIcon />} options={board} value={fromSeq} disabled={pending} onChange={(seq) => onChange('from', seq)} />
      <PointList name="drop" legend="Drop point" icon={<ToIcon />} options={drop} value={toSeq} disabled={pending} onChange={(seq) => onChange('to', seq)} />
      {board.length === 1 && drop.length === 1 ? (
        <p className="bk-pts__one">This bus stops once in each of your cities, so these are set for you. Check the times and carry on.</p>
      ) : null}
    </div>
  );
}
