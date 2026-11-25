'use client';

import { useState } from 'react';
import { BANDS, PRICE_STEP, capFromSlider, sliderValueOf, type Band, type FacetCounts, type Filters as F, type PriceSlider } from '@/lib/domain/search-filters';
import { formatRupees } from '@/lib/format';

const POINTS_SHOWN = 5;

type Props = {
  /** Keeps ids apart: the sidebar and the phone sheet each draw these filters. */
  idPrefix: string;
  filters: F;
  counts: FacetCounts;
  /** The price slider for the list's "from" fares (paise); null when fewer than two prices. */
  priceRange: PriceSlider | null;
  onChange: (next: F) => void;
};

/** "3 buses", read after a number shown on its own. */
function Count({ n, className }: { n: number; className: string }) {
  return (
    <span className={className}>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">
        {n} {n === 1 ? 'bus' : 'buses'}
      </span>
    </span>
  );
}

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** A tick box drawn as a tile: label, optional hint and how many buses it would show. */
function Tile({ id, checked, n, onChange, children }: { id: string; checked: boolean; n: number; onChange: () => void; children: React.ReactNode }) {
  return (
    <label className="bk-ft" htmlFor={id} data-empty={n === 0 && !checked ? '' : undefined}>
      <input className="bk-ft__box" id={id} type="checkbox" checked={checked} disabled={n === 0 && !checked} onChange={onChange} />
      <span className="bk-ft__text">{children}</span>
      <Count className="bk-ft__n" n={n} />
    </label>
  );
}

function Points({
  idPrefix,
  title,
  options,
  picked,
  onChange,
}: {
  idPrefix: string;
  title: string;
  options: { value: string; n: number }[];
  picked: string[];
  onChange: (next: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  if (options.length < 2 && picked.length === 0) return null;
  const shown = all ? options : options.slice(0, POINTS_SHOWN);
  return (
    <fieldset className="bk-fg">
      <legend className="bk-fg__title">{title}</legend>
      <div className="bk-fg__rows">
        {shown.map((o, i) => (
          <label key={o.value} className="bk-fr" htmlFor={`${idPrefix}-${i}`} data-empty={o.n === 0 && !picked.includes(o.value) ? '' : undefined}>
            <input
              className="bk-fr__box"
              id={`${idPrefix}-${i}`}
              type="checkbox"
              checked={picked.includes(o.value)}
              disabled={o.n === 0 && !picked.includes(o.value)}
              onChange={() => onChange(toggle(picked, o.value))}
            />
            <span className="bk-fr__text">{o.value}</span>
            <Count className="bk-fr__n" n={o.n} />
          </label>
        ))}
      </div>
      {options.length > POINTS_SHOWN ? (
        <button className="bk-fg__more" type="button" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${options.length}`}
        </button>
      ) : null}
    </fieldset>
  );
}

/**
 * Every filter for the bus list, each option with the number of buses it would show. Changes apply
 * at once. Drawn in the sidebar on wide screens and in the Filters sheet on phones.
 */
export default function Filters({ idPrefix, filters: f, counts: c, priceRange, onChange }: Props) {
  const set = (patch: Partial<F>) => onChange({ ...f, ...patch });
  const id = (s: string) => `${idPrefix}-${s}`;
  const capText = f.maxFare === null ? 'Any price' : `Up to ${formatRupees(f.maxFare)}`;

  return (
    <div className="bk-filters">
      <fieldset className="bk-fg">
        <legend className="bk-fg__title">Bus type</legend>
        <div className="bk-fg__tiles">
          <Tile id={id('ac')} checked={f.ac.includes('ac')} n={c.ac.ac} onChange={() => set({ ac: toggle(f.ac, 'ac') })}>
            AC
          </Tile>
          <Tile id={id('nonac')} checked={f.ac.includes('nonac')} n={c.ac.nonac} onChange={() => set({ ac: toggle(f.ac, 'nonac') })}>
            Non-AC
          </Tile>
          <Tile id={id('sleeper')} checked={f.seat.includes('sleeper')} n={c.seat.sleeper} onChange={() => set({ seat: toggle(f.seat, 'sleeper') })}>
            Sleeper
          </Tile>
          <Tile id={id('seater')} checked={f.seat.includes('seater')} n={c.seat.seater} onChange={() => set({ seat: toggle(f.seat, 'seater') })}>
            Seater
          </Tile>
        </div>
      </fieldset>

      <fieldset className="bk-fg">
        <legend className="bk-fg__title">Leaves your stop</legend>
        <div className="bk-fg__tiles">
          {BANDS.map((b) => (
            <Tile key={b.key} id={id(`t-${b.key}`)} checked={f.time.includes(b.key)} n={c.time[b.key]} onChange={() => set({ time: toggle<Band>(f.time, b.key) })}>
              <span className="bk-ft__hint">{b.hint}</span>
              {b.label}
            </Tile>
          ))}
        </div>
      </fieldset>

      {priceRange ? (
        <fieldset className="bk-fg">
          <legend className="bk-fg__title">Price</legend>
          <label className="bk-price" htmlFor={id('price')}>
            <span className="bk-price__now">{capText}</span>
            {/* the top is snapped to a whole ₹10 step above the dearest bus, so the far right is always
                reachable; there it means any price */}
            <input
              className="bk-price__range"
              id={id('price')}
              type="range"
              min={priceRange.min}
              max={priceRange.top}
              step={PRICE_STEP}
              // a shared cap off the ₹10 steps (?max=84500) keeps its exact words above; the thumb goes to
              // the step at or above it, never below
              value={sliderValueOf(f.maxFare, priceRange)}
              aria-valuetext={capText}
              onChange={(e) => set({ maxFare: capFromSlider(Number(e.target.value), priceRange) })}
            />
            <span className="bk-price__ends" aria-hidden="true">
              <span>{formatRupees(priceRange.min)}</span>
              <span>{formatRupees(priceRange.max)}</span>
            </span>
          </label>
        </fieldset>
      ) : null}

      <fieldset className="bk-fg">
        <legend className="bk-fg__title">Seats</legend>
        <div className="bk-fg__rows">
          <label className="bk-fr" htmlFor={id('avail')}>
            <input className="bk-fr__box" id={id('avail')} type="checkbox" checked={f.available} onChange={() => set({ available: !f.available })} />
            <span className="bk-fr__text">Has free seats</span>
            <Count className="bk-fr__n" n={c.available} />
          </label>
          <label className="bk-fr" htmlFor={id('single')} data-empty={c.singles === 0 && !f.singles ? '' : undefined}>
            <input
              className="bk-fr__box"
              id={id('single')}
              type="checkbox"
              checked={f.singles}
              disabled={c.singles === 0 && !f.singles}
              onChange={() => set({ singles: !f.singles })}
            />
            <span className="bk-fr__text">
              Single berth free
              <span className="bk-fr__sub">A berth for one, by the window</span>
            </span>
            <Count className="bk-fr__n" n={c.singles} />
          </label>
        </div>
      </fieldset>

      <Points idPrefix={id('bp')} title="Boarding point" options={c.boarding} picked={f.boarding} onChange={(boarding) => set({ boarding })} />
      <Points idPrefix={id('dp')} title="Drop point" options={c.drop} picked={f.drop} onChange={(drop) => set({ drop })} />
    </div>
  );
}
