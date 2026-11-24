'use client';

import { forwardRef, useId, useMemo, useState } from 'react';

const MAX_SHOWN = 8;
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');

/** Cities starting with what was typed first, then those containing it; all of them (A to Z) for an empty box. */
export function suggest(cities: string[], typed: string): string[] {
  const t = key(typed);
  if (!t) return cities.slice(0, MAX_SHOWN);
  const starts = cities.filter((c) => key(c).startsWith(t));
  const inside = cities.filter((c) => !key(c).startsWith(t) && key(c).includes(t));
  return [...starts, ...inside].slice(0, MAX_SHOWN);
}

/** The typed part in bold, the rest plain: "<b>Ma</b>durai". */
function Marked({ city, typed }: { city: string; typed: string }) {
  const t = key(typed);
  const at = t ? key(city).indexOf(t) : -1;
  if (at < 0) return <>{city}</>;
  return (
    <>
      {city.slice(0, at)}
      <b>{city.slice(at, at + t.length)}</b>
      {city.slice(at + t.length)}
    </>
  );
}

type Props = {
  label: string;
  name: 'from' | 'to';
  placeholder: string;
  icon: React.ReactNode;
  cities: string[];
  value: string;
  onChange: (value: string) => void;
  /** A city was picked from the list (not just typed). */
  onPick?: (city: string) => void;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
};

/**
 * One search field with city suggestions from our route stops: an ARIA combobox (list autocomplete).
 * Arrow keys move through the list, Enter or a tap picks, Escape closes; typing a city by hand works
 * too, since matching on the server ignores case and spacing.
 */
const CityField = forwardRef<HTMLInputElement, Props>(function CityField(
  { label, name, placeholder, icon, cities, value, onChange, onPick, invalid, describedBy, className },
  ref,
) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const shown = useMemo(() => suggest(cities, value), [cities, value]);
  // an exact match alone is no help: the box already says it
  const visible = open && shown.length > 0 && !(shown.length === 1 && key(shown[0]) === key(value));

  function pick(city: string) {
    onChange(city);
    setOpen(false);
    setActive(-1);
    onPick?.(city);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(e.key === 'ArrowDown' ? 0 : shown.length - 1);
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (shown.length ? (a + step + shown.length) % shown.length : -1));
    } else if (e.key === 'Enter' && visible && active >= 0 && shown[active]) {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className={`bk-seg bk-city ${className ?? ''}`}>
      {icon}
      <label className="bk-seg__label" htmlFor={`${id}-input`}>
        {label}
      </label>
      <input
        ref={ref}
        className="bk-seg__input"
        id={`${id}-input`}
        name={name}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={listId}
        aria-activedescendant={visible && active >= 0 ? `${id}-opt-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        enterKeyHint="next"
        maxLength={80}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
      />
      <ul className="bk-city__list" id={listId} role="listbox" aria-label={`${label} cities`} hidden={!visible}>
        {shown.map((city, i) => (
          <li
            key={city}
            id={`${id}-opt-${i}`}
            className="bk-city__opt"
            role="option"
            aria-selected={i === active}
            // keep focus in the box, so blur does not close the list before the pick lands
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(city)}
          >
            <Marked city={city} typed={value} />
          </li>
        ))}
      </ul>
    </div>
  );
});

export default CityField;
