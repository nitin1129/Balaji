'use client';

import { useId, useRef, useState } from 'react';
import { CalendarIcon, FromIcon, InfoIcon, SearchIcon, SwapIcon, ToIcon } from './icons';

/** "2026-11-21" plus n days, as the same kind of key. Calendar days only, so UTC is safe here. */
function addDays(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const DAY = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

/** "2026-11-21" -> "Sat, 21 Nov". */
function dayLabel(key: string): string {
  const parts = Object.fromEntries(DAY.formatToParts(new Date(`${key}T00:00:00Z`)).map((p) => [p.type, p.value]));
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');

type Note = { kind: 'error'; field: 'from' | 'to'; text: string } | { kind: 'soon'; text: string } | null;

/**
 * The search card: From, To (with a swap button between them), the travel date with Today and
 * Tomorrow, and Search. Searching itself comes in the next step, so for now a search says so
 * inline. `today` is India's calendar day, worked out on the server so both renders agree.
 */
export default function SearchShell({ today }: { today: string }) {
  const tomorrow = addDays(today, 1);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [date, setDate] = useState(today);
  const [turns, setTurns] = useState(0);
  const [note, setNote] = useState<Note>(null);
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const noteId = `${id}-note`;

  function swap() {
    setFrom(to);
    setTo(from);
    setTurns((t) => t + 1);
    if (note?.kind === 'error') setNote(null);
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const a = tidy(from);
    const b = tidy(to);
    if (!a) {
      setNote({ kind: 'error', field: 'from', text: 'Type where you board the bus.' });
      fromRef.current?.focus();
      return;
    }
    if (!b) {
      setNote({ kind: 'error', field: 'to', text: 'Type where you get off.' });
      toRef.current?.focus();
      return;
    }
    if (a.toLowerCase() === b.toLowerCase()) {
      setNote({ kind: 'error', field: 'to', text: 'From and To are the same place. Change one of them.' });
      toRef.current?.focus();
      return;
    }
    const when = date && date >= today ? dayLabel(date) : dayLabel(today);
    setNote({
      kind: 'soon',
      text: `Buses from ${a} to ${b} on ${when}, with times and free seats, will show right here.`,
    });
  }

  const bad = (field: 'from' | 'to') => (note?.kind === 'error' && note.field === field ? true : undefined);
  const describedBy = (field: 'from' | 'to') => (note?.kind === 'error' && note.field === field ? noteId : undefined);

  return (
    <form className="bk-search" onSubmit={onSubmit} noValidate aria-label="Search buses">
      <div className="bk-search__route">
        <div className="bk-seg bk-seg--from">
          <FromIcon className="bk-seg__icon" />
          <label className="bk-seg__label" htmlFor={`${id}-from`}>
            From
          </label>
          <input
            ref={fromRef}
            className="bk-seg__input"
            id={`${id}-from`}
            name="from"
            type="text"
            placeholder="Boarding city"
            autoComplete="off"
            enterKeyHint="next"
            maxLength={80}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              if (bad('from')) setNote(null);
            }}
            aria-invalid={bad('from')}
            aria-describedby={describedBy('from')}
          />
        </div>

        <button
          className="bk-swap"
          type="button"
          onClick={swap}
          aria-label="Swap From and To"
          style={{ '--turns': turns } as React.CSSProperties}
        >
          <SwapIcon />
        </button>

        <div className="bk-seg bk-seg--to">
          <ToIcon className="bk-seg__icon" />
          <label className="bk-seg__label" htmlFor={`${id}-to`}>
            To
          </label>
          <input
            ref={toRef}
            className="bk-seg__input"
            id={`${id}-to`}
            name="to"
            type="text"
            placeholder="Where you get off"
            autoComplete="off"
            enterKeyHint="next"
            maxLength={80}
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              if (bad('to')) setNote(null);
            }}
            aria-invalid={bad('to')}
            aria-describedby={describedBy('to')}
          />
        </div>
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
            value={date}
            onChange={(e) => setDate(e.target.value)}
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

      <button className="bk-go" type="submit">
        <SearchIcon />
        Search buses
      </button>

      <p
        className={`bk-search__note${note ? ` bk-search__note--${note.kind}` : ''}`}
        id={noteId}
        role="status"
        aria-live="polite"
      >
        {note ? (
          <>
            <InfoIcon />
            <span>
              {note.kind === 'soon' ? <strong>Search opens soon. </strong> : null}
              {note.text}
            </span>
          </>
        ) : null}
      </p>
    </form>
  );
}
