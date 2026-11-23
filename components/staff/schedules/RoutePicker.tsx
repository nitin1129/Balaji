'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckIcon, RouteIcon, SearchIcon } from '@/components/icons';
import { formatDuration, tidyCity } from '@/lib/domain/routes';
import { Field } from '../Field';

/* Pick a route by typing any of its cities or its name. The routes that start where the bus will
   be come first, under their own heading, so the next leg of a day is one press away; the rest
   follow A to Z. The same ARIA combobox as the crew picker: arrows move, Enter picks, Escape closes. */

export type PickRoute = { id: number; name: string; fromCity: string; toCity: string; durationMin: number; cities?: string[] };

/** A city or name to compare, tidied as the routes store cities, then in one case. */
const norm = (s: string) => tidyCity(s).toLowerCase();

function matches(r: PickRoute, q: string): boolean {
  const needle = norm(q);
  if (!needle) return true;
  return [r.name, r.fromCity, r.toCity, ...(r.cities ?? [])].some((s) => norm(s).includes(needle));
}

export default function RoutePicker({
  id,
  label = 'Route',
  routes,
  value,
  onChange,
  error,
  hint,
  startCity,
  startLabel,
}: {
  id: string;
  label?: string;
  routes: PickRoute[];
  value: number | null;
  onChange: (id: number | null) => void;
  error?: string;
  hint?: React.ReactNode;
  /** Where the bus will be: routes starting here are listed first. */
  startCity?: string | null;
  /** The heading over them, like "From Vellore, where bus_103 will be". */
  startLabel?: string;
}) {
  const uid = useId();
  const listId = `${uid}-list`;
  const selected = routes.find((r) => r.id === value) ?? null;
  const [query, setQuery] = useState(selected?.name ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuery(selected?.name ?? '');
  }, [selected?.id, selected?.name]);

  const typed = query.trim() !== '' && query !== selected?.name;
  const groups = useMemo(() => {
    const list = typed ? routes.filter((r) => matches(r, query)) : routes;
    const here = startCity ? list.filter((r) => norm(r.fromCity) === norm(startCity)) : [];
    const rest = list.filter((r) => !here.includes(r));
    return { here, rest };
  }, [routes, query, typed, startCity]);
  const options = [...groups.here, ...groups.rest];

  function pick(r: PickRoute) {
    onChange(r.id);
    setQuery(r.name);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      if (!open) return;
      e.preventDefault();
      if (options[active]) pick(options[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
      setQuery(selected?.name ?? '');
    }
  }

  const activeId = open && options[active] ? `${uid}-opt-${active}` : undefined;
  const option = (r: PickRoute, i: number) => (
    <li
      key={r.id}
      id={`${uid}-opt-${i}`}
      role="option"
      aria-selected={r.id === value}
      className="cp__opt rp__opt"
      data-active={i === active || undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => pick(r)}
      onMouseMove={() => setActive(i)}
    >
      <span className="rp__icon" aria-hidden="true">
        <RouteIcon />
      </span>
      <span className="cp__who">
        <span className="cp__name">{r.name}</span>
        <span className="cp__meta">
          {r.fromCity} to {r.toCity}, {formatDuration(r.durationMin)}
        </span>
      </span>
      {r.id === value ? <CheckIcon className="cp__tick" aria-hidden="true" /> : null}
    </li>
  );

  return (
    <div className="cp rp" data-open={open || undefined}>
      <Field id={id} label={label} error={error} hint={hint}>
        {(c) => (
          <div className="cp__box">
            <span className="cp__lead" aria-hidden="true">
              {selected && !typed ? <RouteIcon /> : <SearchIcon />}
            </span>
            <input
              {...c}
              ref={inputRef}
              className="st-input cp__input rp__input"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              value={query}
              placeholder="Search by city or name"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
                setActive(0);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onClick={() => setOpen(true)}
              onKeyDown={onKeyDown}
              onBlur={() => {
                setOpen(false);
                if (query !== (selected?.name ?? '')) setQuery(selected?.name ?? '');
              }}
            />
            {selected && !typed ? <span className="cp__phone">{formatDuration(selected.durationMin)}</span> : null}
            <ul className="cp__list" id={listId} role="listbox" aria-label={label} hidden={!open}>
              {options.length === 0 ? (
                <li className="cp__none" role="presentation">
                  No route matches “{query.trim()}”.
                </li>
              ) : (
                <>
                  {groups.here.length > 0 ? (
                    <li className="rp__group" role="presentation">
                      {startLabel ?? `From ${startCity}`}
                    </li>
                  ) : null}
                  {groups.here.map((r, i) => option(r, i))}
                  {groups.here.length > 0 && groups.rest.length > 0 ? (
                    <li className="rp__group" role="presentation">
                      Other routes
                    </li>
                  ) : null}
                  {groups.rest.map((r, i) => option(r, groups.here.length + i))}
                </>
              )}
            </ul>
          </div>
        )}
      </Field>
    </div>
  );
}
