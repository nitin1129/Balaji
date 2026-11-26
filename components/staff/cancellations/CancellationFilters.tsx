'use client';

import { useRouter } from 'next/navigation';
import { SearchIcon } from '@/components/icons';
import { CX_TABS, cxHref, type CxFilter, type CxTab } from './href';

/* The Cancellations list's filters, all in the address: the status tabs with a count each (under the
   same search and day), a search for a code, phone or passenger, and the travel day. A plain GET
   form, so it works without script; with script it drops the empty fields from the address. */

export default function CancellationFilters({ base, filter, counts }: { base: string; filter: CxFilter; counts: Record<CxTab, number> }) {
  const router = useRouter();
  return (
    <div className="cxf">
      <nav className="sf-chips cxf-tabs" aria-label="Status">
        {CX_TABS.map((t) => (
          <a key={t.id} className="sf-chip" href={cxHref(base, { ...filter, tab: t.id })} aria-current={filter.tab === t.id ? 'page' : undefined}>
            {t.label}
            <span className="sf-chip__count">
              {counts[t.id]}
              <span className="sr-only"> cancellations</span>
            </span>
          </a>
        ))}
      </nav>
      <form
        key={cxHref(base, filter)}
        className="cxf-row"
        method="get"
        action={base}
        role="search"
        aria-label="Find cancellations"
        onSubmit={(event) => {
          event.preventDefault();
          const d = new FormData(event.currentTarget);
          const text = (k: string) => String(d.get(k) ?? '').trim();
          router.push(cxHref(base, { tab: filter.tab, q: text('q'), date: text('date') }));
        }}
      >
        {filter.tab !== 'requested' ? <input type="hidden" name="tab" value={filter.tab} /> : null}
        <div className="sf-search cxf-search">
          <span className="sf-search__icon">
            <SearchIcon />
          </span>
          <label className="sr-only" htmlFor="cxf-q">
            Code, phone or passenger
          </label>
          <input id="cxf-q" name="q" type="search" className="st-input sf-search__input" placeholder="Code, phone or passenger" defaultValue={filter.q} maxLength={60} autoComplete="off" />
        </div>
        <label className="cxf-date">
          <span className="cxf-date__label">Travel date</span>
          <input
            name="date"
            type="date"
            className="st-input"
            defaultValue={filter.date}
            onChange={(e) => {
              // only a whole date: typing a year digit by digit must not send half a date
              if (e.target.value === '' || /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) e.currentTarget.form?.requestSubmit();
            }}
          />
        </label>
        <button type="submit" className="st-btn st-btn--secondary st-btn--md cxf-go">
          <span className="st-btn__label">Search</span>
        </button>
        {filter.q || filter.date ? (
          <a className="st-btn st-btn--ghost st-btn--md cxf-clear" href={cxHref(base, { tab: filter.tab })}>
            <span className="st-btn__label">Clear</span>
          </a>
        ) : null}
      </form>
    </div>
  );
}
