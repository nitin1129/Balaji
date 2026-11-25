'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition } from 'react';
import { addDays } from '@/lib/domain/documents';
import { carryParams } from '@/lib/domain/search-filters';
import CityField from './CityField';
import { dayLabel } from './days';
import { CalendarIcon, FromIcon, InfoIcon, SearchIcon, SwapIcon, ToIcon } from './icons';

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const same = (a: string, b: string) => tidy(a).toLocaleLowerCase('en-IN') === tidy(b).toLocaleLowerCase('en-IN');

type Note = { field: 'from' | 'to' | 'date'; text: string } | null;

/**
 * The search card: From and To with city suggestions from our stops (and a swap button between
 * them), the travel date with Today and Tomorrow, and Search, which opens /search?from=&to=&date=.
 * `today` is India's calendar day, worked out on the server so both renders agree. On the results
 * page it starts filled in with the current search.
 */
export default function SearchShell({
  today,
  cities,
  initial,
  label = 'Search buses',
  keepFilters = false,
  lastDate,
}: {
  today: string;
  /** The last day seats are sold for (today + Settings' bookAheadDays): the date picker stops there. */
  lastDate?: string;
  cities: string[];
  initial?: { from: string; to: string; date: string };
  label?: string;
  /** On the results page: a new search keeps the list's filters and sort (points only for the same two cities). */
  keepFilters?: boolean;
}) {
  const router = useRouter();
  const tomorrow = addDays(today, 1);
  const [from, setFrom] = useState(initial?.from ?? '');
  const [to, setTo] = useState(initial?.to ?? '');
  const [date, setDate] = useState(initial?.date && initial.date >= today ? initial.date : today);
  const [turns, setTurns] = useState(0);
  const [note, setNote] = useState<Note>(null);
  const [pending, startTransition] = useTransition();
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const noteId = `${id}-note`;

  function swap() {
    setFrom(to);
    setTo(from);
    setTurns((t) => t + 1);
    setNote(null);
  }

  /** The city as we store it when it is one of ours ("madurai" -> "Madurai"), else as typed. */
  const known = (typed: string) => cities.find((c) => same(c, typed));

  function fail(field: 'from' | 'to', text: string) {
    setNote({ field, text });
    (field === 'from' ? fromRef : toRef).current?.focus();
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const a = tidy(from);
    const b = tidy(to);
    if (!a) return fail('from', 'Type where you board the bus.');
    if (!b) return fail('to', 'Type where you get off.');
    if (same(a, b)) return fail('to', 'From and To are the same place. Change one of them.');
    if (lastDate && date > lastDate) {
      setNote({ field: 'date', text: `We sell seats up to ${dayLabel(lastDate)}. Pick a date up to then.` });
      dateRef.current?.focus();
      return;
    }
    if (cities.length && !known(a)) return fail('from', `Our buses do not stop at "${a}". Pick a city from the list.`);
    if (cities.length && !known(b)) return fail('to', `Our buses do not stop at "${b}". Pick a city from the list.`);
    const when = date && date >= today ? date : today;
    const params = new URLSearchParams({ from: known(a) ?? a, to: known(b) ?? b, date: when });
    if (keepFilters) {
      const sameCities = !!initial && same(a, initial.from) && same(b, initial.to);
      carryParams(window.location.search, { points: sameCities }).forEach((value, key) => params.append(key, value));
    }
    startTransition(() => router.push(`/search?${params}`));
  }

  const bad = (field: 'from' | 'to') => note?.field === field;
  const describedBy = (field: 'from' | 'to') => (bad(field) ? noteId : undefined);

  return (
    <form className="bk-search" action="/search" method="get" onSubmit={onSubmit} noValidate aria-label={label}>
      <div className="bk-search__route">
        <CityField
          ref={fromRef}
          className="bk-seg--from"
          label="From"
          name="from"
          placeholder="Boarding city"
          icon={<FromIcon className="bk-seg__icon" />}
          cities={cities}
          value={from}
          onChange={(v) => {
            setFrom(v);
            if (bad('from')) setNote(null);
          }}
          onPick={() => {
            if (!tidy(to)) toRef.current?.focus();
          }}
          invalid={bad('from')}
          describedBy={describedBy('from')}
        />

        <button
          className="bk-swap"
          type="button"
          onClick={swap}
          aria-label="Swap From and To"
          style={{ '--turns': turns } as React.CSSProperties}
        >
          <SwapIcon />
        </button>

        <CityField
          ref={toRef}
          className="bk-seg--to"
          label="To"
          name="to"
          placeholder="Where you get off"
          icon={<ToIcon className="bk-seg__icon" />}
          cities={cities}
          value={to}
          onChange={(v) => {
            setTo(v);
            if (bad('to')) setNote(null);
          }}
          invalid={bad('to')}
          describedBy={describedBy('to')}
        />
      </div>

      <div className="bk-search__when">
        <div className="bk-seg bk-seg--date">
          <CalendarIcon className="bk-seg__icon" />
          <label className="bk-seg__label" htmlFor={`${id}-date`}>
            Date of travel
          </label>
          <input
            className="bk-seg__input"
            id={`${id}-date`}
            name="date"
            type="date"
            min={today}
            max={lastDate}
            ref={dateRef}
            aria-describedby={note?.field === 'date' ? noteId : undefined}
            aria-invalid={note?.field === 'date' || undefined}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              if (note?.field === 'date') setNote(null);
            }}
          />
        </div>
        <div className="bk-chips" role="group" aria-label="Quick dates">
          {[
            { key: today, label: 'Today' },
            { key: tomorrow, label: 'Tomorrow' },
          ].map((c) => (
            <button
              key={c.label}
              className="bk-chip"
              type="button"
              aria-pressed={date === c.key}
              onClick={() => setDate(c.key)}
            >
              {c.label}
              <span className="bk-chip__day">{dayLabel(c.key).split(', ')[1]}</span>
            </button>
          ))}
        </div>
      </div>

      <button className="bk-go" type="submit" aria-disabled={pending || undefined}>
        {pending ? <span className="bk-go__spin" aria-hidden="true" /> : <SearchIcon />}
        {pending ? 'Searching' : 'Search buses'}
      </button>

      <p className={`bk-search__note${note ? ' bk-search__note--error' : ''}`} id={noteId} role="status" aria-live="polite">
        {note ? (
          <>
            <InfoIcon />
            <span>{note.text}</span>
          </>
        ) : null}
      </p>
    </form>
  );
}
