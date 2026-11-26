'use client';

import { useEffect, useRef } from 'react';

/* The agents' Trips controls: one row of day chips that scrolls sideways (the chosen day is scrolled
   into view), and a date field for any day up to the book-ahead limit. Picking a date goes there at
   once; the Show button is for keyboards and for pages without JavaScript (the form is a plain GET). */

export type DayChip = { key: string; label: string; href: string; current: boolean };

export function DayStrip({ days }: { days: DayChip[] }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !ref.current) return;
    const strip = ref.current;
    strip.scrollLeft = Math.max(0, el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2);
  }, []);
  return (
    <nav ref={ref} className="ag-days" aria-label="Day">
      {days.map((d) => (
        <a key={d.key} className="sf-chip" href={d.href} aria-current={d.current ? 'page' : undefined}>
          {d.label}
        </a>
      ))}
    </nav>
  );
}

export function DatePick({ value, min, max }: { value: string; min: string; max: string }) {
  return (
    <form className="ag-pick" action="/agent/trips" method="get">
      <label className="sr-only" htmlFor="ag-pick-day">
        Go to a date
      </label>
      <input
        id="ag-pick-day"
        className="st-input ag-pick__input"
        type="date"
        name="day"
        defaultValue={value}
        min={min}
        max={max}
        required
        onChange={(e) => {
          const v = e.currentTarget.value;
          if (v && v >= min && v <= max) e.currentTarget.form?.requestSubmit();
        }}
      />
      <button type="submit" className="st-btn st-btn--secondary st-btn--md">
        <span className="st-btn__label">Show</span>
      </button>
    </form>
  );
}
