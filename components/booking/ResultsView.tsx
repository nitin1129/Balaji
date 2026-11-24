'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BANDS,
  EMPTY_FILTERS,
  SORTS,
  activeCount,
  applyFilters,
  facetCounts,
  filtersToParams,
  sortTrips,
  type Filters as F,
  type SortKey,
} from '@/lib/domain/search-filters';
import { formatRupees } from '@/lib/format';
import Filters from './Filters';
import ResultCard, { type ListedTrip } from './ResultCard';
import SortBar from './SortBar';
import { CloseIcon, FilterIcon } from './icons';

type Chip = { key: string; label: string; remove: (f: F) => F };

/** Every filter that is on, as a removable chip. */
function chipsOf(f: F): Chip[] {
  const out: Chip[] = [];
  for (const v of f.ac) out.push({ key: `ac-${v}`, label: v === 'ac' ? 'AC' : 'Non-AC', remove: (x) => ({ ...x, ac: x.ac.filter((a) => a !== v) }) });
  for (const v of f.seat) out.push({ key: `seat-${v}`, label: v === 'sleeper' ? 'Sleeper' : 'Seater', remove: (x) => ({ ...x, seat: x.seat.filter((a) => a !== v) }) });
  for (const v of f.time) {
    const band = BANDS.find((b) => b.key === v)!;
    out.push({ key: `time-${v}`, label: band.label, remove: (x) => ({ ...x, time: x.time.filter((a) => a !== v) }) });
  }
  if (f.maxFare !== null) out.push({ key: 'max', label: `Up to ${formatRupees(f.maxFare)}`, remove: (x) => ({ ...x, maxFare: null }) });
  if (f.available) out.push({ key: 'avail', label: 'Has free seats', remove: (x) => ({ ...x, available: false }) });
  if (f.singles) out.push({ key: 'single', label: 'Single berth free', remove: (x) => ({ ...x, singles: false }) });
  for (const v of f.boarding) out.push({ key: `bp-${v}`, label: `From ${v}`, remove: (x) => ({ ...x, boarding: x.boarding.filter((a) => a !== v) }) });
  for (const v of f.drop) out.push({ key: `dp-${v}`, label: `To ${v}`, remove: (x) => ({ ...x, drop: x.drop.filter((a) => a !== v) }) });
  return out;
}

const plural = (n: number) => `${n} ${n === 1 ? 'bus' : 'buses'}`;

/**
 * The bus list with its filters and sort, all in the browser over the trips the server found. The
 * search itself (from, to, date) is the address; filters and sort are added to it as they change,
 * so a filtered list can be shared or reloaded. Wide: filters in a sidebar, sort over the list.
 * Phone: a sticky "Filters · Sort" bar opens both in a bottom sheet.
 */
export default function ResultsView({
  trips,
  base,
  initial,
}: {
  trips: ListedTrip[];
  base: { from: string; to: string; date: string };
  initial: { filters: F; sort: SortKey };
}) {
  const [filters, setFilters] = useState<F>(initial.filters);
  const [sort, setSort] = useState<SortKey>(initial.sort);
  const sheet = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const shown = useMemo(() => sortTrips(applyFilters(trips, filters), sort), [trips, filters, sort]);
  const counts = useMemo(() => facetCounts(trips, filters), [trips, filters]);
  const priceRange = useMemo(() => {
    const prices = trips.map((t) => t.fareFrom).filter((p): p is number => p !== null);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return prices.length && max > min ? { min, max } : null;
  }, [trips]);
  const chips = chipsOf(filters);
  const on = activeCount(filters);
  const sortLabel = SORTS.find((s) => s.key === sort)!.label;

  // keep the address in step, without a navigation (Next keeps its router in sync with replaceState)
  useEffect(() => {
    const p = filtersToParams(filters, sort);
    const all = new URLSearchParams({ from: base.from, to: base.to, date: base.date });
    p.forEach((v, k) => all.append(k, v));
    const next = `${window.location.pathname}?${all}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', next);
  }, [filters, sort, base.from, base.to, base.date]);

  const openSheet = () => sheet.current?.showModal();
  const closeSheet = () => sheet.current?.close();
  const clear = () => setFilters(EMPTY_FILTERS);

  return (
    <div className="bk-sr__layout">
      <aside className="bk-sr__side" aria-labelledby="bk-side-title">
        <div className="bk-sr__sidehead">
          <h2 className="bk-sr__sidetitle" id="bk-side-title">
            Filters
          </h2>
          {on ? (
            <button className="bk-link" type="button" onClick={clear}>
              Clear all
            </button>
          ) : null}
        </div>
        <Filters idPrefix="side" filters={filters} counts={counts} priceRange={priceRange} onChange={setFilters} />
      </aside>

      <section className="bk-sr__list" aria-labelledby="bk-list-title">
        <div className="bk-sr__bar">
          <h2 className="bk-sr__count" id="bk-list-title" aria-live="polite">
            {shown.length === trips.length ? plural(trips.length) : `${shown.length} of ${plural(trips.length)}`}
          </h2>
          <SortBar idPrefix="bar" value={sort} onChange={setSort} />
        </div>

        {chips.length ? (
          <ul className="bk-chipset" aria-label="Filters on">
            {chips.map((c) => (
              <li key={c.key}>
                <button className="bk-fchip" type="button" onClick={() => setFilters(c.remove(filters))} aria-label={`Remove filter: ${c.label}`}>
                  {c.label}
                  <CloseIcon />
                </button>
              </li>
            ))}
            {chips.length > 1 ? (
              <li>
                <button className="bk-link" type="button" onClick={clear}>
                  Clear all
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}

        {shown.length ? (
          <ol className="bk-results">
            {shown.map((t, i) => (
              <li key={t.tripId} className="bk-results__item" style={{ '--i': Math.min(i, 8) } as React.CSSProperties}>
                <ResultCard trip={t} />
              </li>
            ))}
          </ol>
        ) : (
          <div className="bk-noresult" role="status">
            <p className="bk-noresult__title">No buses match these filters</p>
            <p className="bk-noresult__text">
              {plural(trips.length)} {trips.length === 1 ? 'runs' : 'run'} on this day. Take a filter off to see more.
            </p>
            <button className="bk-btn" type="button" onClick={clear}>
              Clear filters
            </button>
          </div>
        )}

        <div className="bk-dock">
          <button ref={opener} className="bk-dock__btn" type="button" onClick={openSheet} aria-haspopup="dialog">
            <FilterIcon />
            <span>
              Filters <span aria-hidden="true">·</span> Sort
            </span>
            {on ? (
              <span className="bk-dock__n" aria-label={`${on} on`}>
                {on}
              </span>
            ) : null}
            <span className="bk-dock__sort">{sortLabel}</span>
          </button>
        </div>
      </section>

      <dialog
        ref={sheet}
        className="bk-sheet"
        aria-labelledby="bk-sheet-title"
        onClick={(e) => {
          // a tap on the dimmed backdrop (the dialog box itself, outside its panel) closes it
          if (e.target === e.currentTarget) closeSheet();
        }}
        onClose={() => opener.current?.focus()}
      >
        <div className="bk-sheet__panel">
          <div className="bk-sheet__head">
            <h2 className="bk-sheet__title" id="bk-sheet-title">
              Filters and sort
            </h2>
            <button className="bk-sheet__x" type="button" onClick={closeSheet} aria-label="Close">
              <CloseIcon />
            </button>
          </div>
          <div className="bk-sheet__body">
            <SortBar idPrefix="sheet-sort" value={sort} onChange={setSort} variant="list" />
            <Filters idPrefix="sheet" filters={filters} counts={counts} priceRange={priceRange} onChange={setFilters} />
          </div>
          <div className="bk-sheet__foot">
            <button className="bk-sheet__clear" type="button" onClick={clear} disabled={on === 0}>
              Clear all
            </button>
            <button className="bk-btn bk-sheet__done" type="button" onClick={closeSheet}>
              Show {plural(shown.length)}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
