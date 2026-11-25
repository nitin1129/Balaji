'use client';

import { useState } from 'react';
import SearchShell from './SearchShell';

/**
 * The top of the results page, on the night band: the route and date as the page's heading, and
 * the search card to change them. Wide screens always show the card; phones show the heading with
 * Change, which opens the card in place.
 */
export default function ModifySearch({
  from,
  to,
  dayText,
  countText,
  today,
  cities,
  date,
  lastDate,
  startOpen = false,
}: {
  from: string;
  to: string;
  dayText: string;
  countText: string | null;
  today: string;
  cities: string[];
  date: string;
  /** The last day seats are sold for. */
  lastDate?: string;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="bk-mod" data-open={open ? '' : undefined}>
      <div className="bk-mod__head">
        <h1 className="bk-mod__title">
          <span className="bk-mod__city">{from || 'From?'}</span>
          <span className="bk-mod__arrow" aria-hidden="true" />
          <span className="sr-only"> to </span>
          <span className="bk-mod__city">{to || 'To?'}</span>
        </h1>
        <p className="bk-mod__sub">
          {dayText}
          {countText ? <span className="bk-mod__n">{countText}</span> : null}
        </p>
        <button className="bk-mod__toggle" type="button" aria-expanded={open} aria-controls="bk-mod-form" onClick={() => setOpen((v) => !v)}>
          {open ? 'Close' : 'Change'}
        </button>
      </div>
      <div className="bk-mod__form" id="bk-mod-form">
        <SearchShell today={today} cities={cities} initial={{ from, to, date }} lastDate={lastDate} label="Change your search" keepFilters />
      </div>
    </div>
  );
}
