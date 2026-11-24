'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon, ArrowDownIcon, ArrowUpIcon, CheckIcon, LockIcon, PlusIcon, ScheduleIcon, TrashIcon } from '@/components/icons';
import { MAX_STOPS, defaultRouteName, formatDuration, joinMinutes, splitMinutes, tidyCity } from '@/lib/domain/routes';
import { createRouteAction, saveRouteAction, type RouteActionResult } from '@/lib/server/route-actions';
import type { RouteErrors, RouteStop } from '@/lib/server/routes';
import Button from '../Button';
import { ErrorSummary, Field, Switch } from '../Field';
import FormBar, { barState } from '../FormBar';
import { FormLayout, FormSection, Tips } from '../FormLayout';
import { useFormGuard, useSavedFlash } from '../formGuard';
import { useEditCard } from '../EditCard';
import { GuidedBar, GuidedFrame, Rail, Step, Ticket, TicketPart, stampPause, useGuided } from '../Guided';
import { toast } from '../Toast';
import RoutePreview, { type PreviewStop } from './RoutePreview';

/* Add a route (/admin/routes/new) or change one (on /admin/routes/[id], inside its Stops card).
   Adding is a short journey: the stops in order first (each a city, with the cities already used
   as suggestions, a boarding or drop point and the time from the start), then its name (blank
   takes the ends' names), then a ticket to check before adding. Stops are added at the end, moved
   up or down with buttons (the pressed button keeps focus) and removed. Stops that booked seats
   rely on stay where they are: their move and remove buttons are off and a note says why. A
   preview draws the route as it is typed. Every problem shows by its field and at the top (opening
   the step it is on); a failed save keeps everything as typed. */

const OFFLINE = 'Not saved. Check the connection and try again.';

type Row = { key: string; id?: number; city: string; point: string; hours: string; minutes: string; bookedTrips: number };


function rowFrom(stop: RouteStop): Row {
  const t = splitMinutes(stop.minutesFromStart);
  return {
    key: `s${stop.id}`,
    id: stop.id,
    city: stop.city,
    point: stop.point,
    hours: String(t.hours),
    minutes: stop.seq === 0 ? '0' : String(t.minutes).padStart(2, '0'),
    bookedTrips: stop.bookedTrips,
  };
}

/** A stop still to be typed. Keys only need to differ within one editor, and match between server and browser. */
const blankRow = (key: string): Row => ({ key, city: '', point: '', hours: '', minutes: '', bookedTrips: 0 });

const minutesOf = (row: Row, index: number) => (index === 0 ? 0 : joinMinutes(row.hours, row.minutes));

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Run a Server Action; a dropped connection comes back as a readable error, never a crash. */
async function call(run: () => Promise<RouteActionResult>): Promise<RouteActionResult | null> {
  try {
    // undefined when the action redirected (signed out meanwhile): the router is already moving
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

export type ExistingRoute = {
  id: number;
  name: string;
  isActive: boolean;
  stops: RouteStop[];
  bookedUpTo: number | null;
  /** Its scheduled trips still to come: their times follow these stops. */
  upcomingTrips?: number;
};

export default function RouteEditor({ existing, cities }: { existing?: ExistingRoute; cities: string[] }) {
  const router = useRouter();
  const card = useEditCard();
  const editing = existing !== undefined;
  const [name, setName] = useState(existing?.name ?? '');
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [rows, setRows] = useState<Row[]>(() => (existing ? existing.stops.map(rowFrom) : [blankRow('n0'), blankRow('n1')]));
  const added = useRef(2);
  const [bookedUpTo, setBookedUpTo] = useState<number | null>(existing?.bookedUpTo ?? null);
  const [errors, setErrors] = useState<RouteErrors>({});
  const [pending, setPending] = useState(false);
  const [stamped, setStamped] = useState(false);
  const [said, setSaid] = useState('');
  const summaryRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, markSaved] = useSavedFlash(`route-${existing?.id ?? 'new'}`);
  /** What the form held when it opened or last saved: anything else is unsaved. */
  const print = (n: string, active: boolean, list: Row[]) => JSON.stringify([n, active, list.map((r) => [r.id, r.city, r.point, r.hours, r.minutes])]);
  const [lastSaved, setLastSaved] = useState(() => ({ name, isActive, rows }));
  const dirty = print(name, isActive, rows) !== print(lastSaved.name, lastSaved.isActive, lastSaved.rows);
  // Ctrl+S adds at once from any step when adding (the bar's Add is on the last)
  useFormGuard({ dirty, root: formRef, submit: editing ? undefined : () => void save() });

  /** A stop that booked seats rely on: it keeps its place. Such stops are always the first few. */
  const held = (i: number) => bookedUpTo !== null && i <= bookedUpTo && rows[i]?.id !== undefined;
  const lastHeld = bookedUpTo !== null ? rows[bookedUpTo] : undefined;
  const bookedTripsAll = rows[0]?.bookedTrips ?? 0;

  // a problem is fixed as soon as that field changes: drop its message
  const clear = (key: keyof RouteErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));

  /** Stop numbers in the messages no longer match once stops move: start those messages afresh. */
  const clearStopErrors = () =>
    setErrors((e) => {
      const kept: RouteErrors = {};
      if (e.name) kept.name = e.name;
      return kept;
    });

  const update = (key: string, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /** After the list re-renders, focus the first of these that exists (in the list, then the page). */
  const focusNext = useRef<string[] | null>(null);
  const focusLater = (...selectors: string[]) => {
    focusNext.current = selectors;
  };
  useEffect(() => {
    const selectors = focusNext.current;
    if (!selectors) return;
    focusNext.current = null;
    for (const selector of selectors) {
      const el = listRef.current?.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>(selector);
      if (el) {
        el.focus();
        return;
      }
    }
  });

  function move(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to >= rows.length) return;
    const row = rows[index];
    const next = [...rows];
    next.splice(index, 1);
    next.splice(to, 0, row);
    setRows(next);
    clearStopErrors();
    setSaid(`${row.city || 'Stop'} moved to stop ${to + 1} of ${rows.length}`);
    // the pressed arrow moves with its stop; at the first or last place, the other arrow takes focus
    const dir = by < 0 ? 'up' : 'down';
    const other = by < 0 ? 'down' : 'up';
    focusLater(
      `[data-row="${row.key}"] [data-move="${dir}"]:not(:disabled)`,
      `[data-row="${row.key}"] [data-move="${other}"]:not(:disabled)`,
    );
  }

  function remove(index: number) {
    const row = rows[index];
    const next = rows.filter((r) => r.key !== row.key);
    setRows(next);
    clearStopErrors();
    setSaid(`${row.city || `Stop ${index + 1}`} removed`);
    const after = next[Math.min(index, next.length - 1)];
    focusLater(`[data-row="${after.key}"] input`, '#rt-add');
  }

  function add() {
    if (rows.length >= MAX_STOPS) return;
    const row = blankRow(`n${added.current++}`);
    setRows((list) => [...list, row]);
    clearStopErrors();
    setSaid(`Stop ${rows.length + 1} added`);
    focusLater(`[data-row="${row.key}"] input`);
  }

  // the steps of adding a route: the stops first (they decide the name), then the name, then the ticket
  const stopsNeed = (() => {
    if (rows.some((r) => !r.city.trim() || !r.point.trim())) return 'Fill in the city and point of every stop';
    let prev = 0;
    for (let i = 1; i < rows.length; i++) {
      const m = minutesOf(rows[i], i);
      if (m === null || m <= prev) return `Give ${rows[i].city.trim() || `stop ${i + 1}`} a time later than the stop before`;
      prev = m;
    }
    return null;
  })();
  const g = useGuided([
    { id: 'stops', label: 'Stops', fields: ['stops', ...rows.flatMap((_, i) => [`stop.${i}.city`, `stop.${i}.point`, `stop.${i}.minutes`])], need: stopsNeed },
    { id: 'name', label: 'Name', fields: ['name'] },
    { id: 'check', label: 'Check' },
  ]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (editing) {
      event.preventDefault();
      void save();
      return;
    }
    g.submit(event, () => void save(), showStepProblems);
  }

  /** Continue before the stops are ready: point at the first stop missing something. */
  function showStepProblems() {
    const i = rows.findIndex((r) => !r.city.trim() || !r.point.trim());
    const r = rows[i];
    if (r) document.getElementById(`rt-${r.key}-${r.city.trim() ? 'point' : 'city'}`)?.focus();
    else {
      let prev = 0;
      for (let j = 1; j < rows.length; j++) {
        const m = minutesOf(rows[j], j);
        if (m === null || m <= prev) {
          document.getElementById(`rt-${rows[j].key}-hours`)?.focus();
          break;
        }
        prev = m;
      }
    }
  }

  async function save() {
    if (pending) return;
    setPending(true);
    setErrors({});
    const stops = rows.map((r, i) => ({ id: r.id, city: r.city, point: r.point, minutesFromStart: minutesOf(r, i) }));
    const result = await call(() =>
      existing ? saveRouteAction(existing.id, { name, isActive, stops }) : createRouteAction({ name, stops }),
    );
    if (!result) {
      setPending(false);
      return;
    }
    if (!result.ok) {
      setPending(false);
      setErrors(result.errors);
      // one place for focus: the summary (the guided form also opens the step with the first problem)
      if (editing) requestAnimationFrame(() => summaryRef.current?.focus());
      else g.showProblems(result.errors);
      return;
    }
    if (existing) {
      // carry on from the stops as saved: new stops now have ids
      const next = result.stops.map(rowFrom);
      setRows(next);
      setLastSaved({ name, isActive, rows: next });
      setBookedUpTo(result.bookedUpTo);
      setPending(false);
      markSaved();
      toast('Changes saved');
      // in its card: the card refreshes the page and closes once the saved values have landed
      if (card) card.close(true);
      else router.refresh();
      return;
    }
    toast('Route added');
    // the ticket is stamped, then the list opens (busy all along)
    setStamped(true);
    window.setTimeout(() => router.push('/admin/routes'), stampPause());
  }

  const first = tidyCity(rows[0]?.city ?? '');
  const last = tidyCity(rows[rows.length - 1]?.city ?? '');
  const autoName = first && last && rows.length >= 2 ? defaultRouteName(first, last) : '';

  const summaryFields = [
    { key: 'name', id: 'rt-name', label: 'Route name' },
    { key: 'isActive', id: 'rt-active', label: 'In use' },
    { key: 'stops', id: 'rt-h-stops', label: 'Stops' },
    ...rows.flatMap((r, i) => [
      { key: `stop.${i}.city`, id: `rt-${r.key}-city`, label: `Stop ${i + 1} city` },
      { key: `stop.${i}.point`, id: `rt-${r.key}-point`, label: `Stop ${i + 1} point` },
      { key: `stop.${i}.minutes`, id: `rt-${r.key}-hours`, label: `Stop ${i + 1} time` },
    ]),
  ];

  const preview: PreviewStop[] = rows.map((r, i) => ({
    key: r.key,
    city: tidyCity(r.city),
    point: r.point.trim(),
    minutes: minutesOf(r, i),
  }));

  const aside = (
    <>
      <RoutePreview stops={preview} />
      <Tips
        items={[
          'The time to each stop is counted from where the bus starts, not from the stop before.',
          'A city the bus calls at twice is fine: give each stop its own boarding or drop point.',
          'Fares are set per part of the route on the Fares page, once the stops are saved.',
        ]}
      />
    </>
  );

  const routeSection = (
        <FormSection id="rt-h-route" title={editing ? 'Name and use' : 'What is it called?'} description="How it shows in lists and pickers.">
          <Field
            id="rt-name"
            span={editing ? 7 : 12}
            label="Route name"
            optional
            error={errors.name}
            hint={autoName ? `Leave it blank to call it ${autoName}.` : 'Like Chennai to Madurai via Trichy.'}
          >
            {(c) => (
              <input
                {...c}
                className="st-input"
                value={name}
                placeholder={autoName || undefined}
                onChange={(e) => {
                  setName(e.target.value);
                  clear('name');
                }}
                autoComplete="off"
                maxLength={191}
              />
            )}
          </Field>
          {editing ? (
            <div data-span="5" className="rt-active">
              <Switch
                id="rt-active"
                label="In use"
                checked={isActive}
                onChange={(on) => {
                  setIsActive(on);
                  clear('isActive');
                }}
                hint={isActive ? 'Offered when you schedule trips.' : 'Not offered for new schedules. Trips already scheduled still run.'}
              />
            </div>
          ) : null}
        </FormSection>
  );

  const stopsSection = (
        <FormSection
          id="rt-h-stops"
          headingTabIndex={-1}
          className="rt-stops-section"
          title="Stops"
          description="In the order the bus calls at them, with the time from the start to each."
        >
          {errors.stops ? (
            <p className="st-callout st-callout--danger rt-callout" role="alert">
              <AlertIcon />
              <span>{errors.stops}</span>
            </p>
          ) : null}
          {bookedUpTo !== null && lastHeld ? (
            <p className="st-callout st-callout--info rt-callout">
              <LockIcon />
              <span>
                {`Bookings on ${plural(bookedTripsAll, 'trip')} use the stops up to ${lastHeld.city || `stop ${bookedUpTo + 1}`}, so those stay in place. You can still change their names and times. New stops go after ${lastHeld.city || 'them'}.`}
              </span>
            </p>
          ) : null}
          {existing?.upcomingTrips ? (
            <p className="st-callout st-callout--info rt-callout">
              <ScheduleIcon />
              <span>
                {`${plural(existing.upcomingTrips, 'trip')} coming up ${existing.upcomingTrips === 1 ? 'uses' : 'use'} these times. A longer journey is checked against each bus’s next trip and its crew.`}
              </span>
            </p>
          ) : null}

          <ol className="rt-stops" ref={listRef}>
            {rows.map((r, i) => {
              const locked = held(i);
              const isFirst = i === 0;
              const isLast = i === rows.length - 1;
              const label = isFirst ? 'Start' : isLast ? 'End' : `Stop ${i + 1}`;
              const upOk = i > 0 && !locked && !held(i - 1);
              const downOk = !isLast && !locked;
              const removeOk = rows.length > 2 && !locked;
              const err = (part: 'city' | 'point' | 'minutes') => errors[`stop.${i}.${part}`];
              const timeErr = err('minutes');
              const where = r.city.trim() || `stop ${i + 1}`;
              return (
                <li key={r.key} className={`rt-stop${locked ? ' is-held' : ''}`} data-row={r.key}>
                  <span className="rt-stop__mark" aria-hidden="true">
                    {i + 1}
                  </span>
                  <p className="rt-stop__label">
                    <span>{label}</span>
                    {locked ? (
                      <span className="rt-stop__held">
                        <LockIcon />
                        {`Booked on ${plural(r.bookedTrips, 'trip')}`}
                      </span>
                    ) : null}
                  </p>
                  <div className="rt-stop__fields">
                    <Field id={`rt-${r.key}-city`} label="City" error={err('city')}>
                      {(c) => (
                        <input
                          {...c}
                          className="st-input"
                          value={r.city}
                          list="rt-cities"
                          onChange={(e) => {
                            update(r.key, { city: e.target.value });
                            clear(`stop.${i}.city`);
                          }}
                          onBlur={(e) => {
                            const tidy = tidyCity(e.target.value);
                            if (tidy !== r.city) update(r.key, { city: tidy });
                          }}
                          autoComplete="off"
                          autoCapitalize="words"
                          maxLength={128}
                        />
                      )}
                    </Field>
                    <Field
                      id={`rt-${r.key}-point`}
                      label={isFirst ? 'Boarding point' : isLast ? 'Drop point' : 'Boarding or drop point'}
                      error={err('point')}
                    >
                      {(c) => (
                        <input
                          {...c}
                          className="st-input"
                          value={r.point}
                          onChange={(e) => {
                            update(r.key, { point: e.target.value });
                            clear(`stop.${i}.point`);
                          }}
                          autoComplete="off"
                          maxLength={191}
                        />
                      )}
                    </Field>
                    {isFirst ? (
                      <div className="st-field rt-time">
                        <p className="st-field__label">Time from start</p>
                        <p className="rt-time__start">Starts here, at 0 h</p>
                        {timeErr ? (
                          <p className="st-field__error" id={`rt-${r.key}-hours`} tabIndex={-1}>
                            <AlertIcon />
                            {timeErr}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <fieldset
                        className="st-field rt-time"
                        data-invalid={timeErr ? true : undefined}
                        aria-describedby={timeErr ? `rt-${r.key}-time-error` : undefined}
                      >
                        <legend className="st-field__label">Time from start</legend>
                        <div className="rt-time__boxes">
                          <label className="rt-time__box">
                            <input
                              id={`rt-${r.key}-hours`}
                              className="st-input"
                              inputMode="numeric"
                              value={r.hours}
                              aria-label={`Hours from the start to ${where}`}
                              aria-invalid={timeErr ? true : undefined}
                              onChange={(e) => {
                                update(r.key, { hours: e.target.value.replace(/\D/g, '').slice(0, 2) });
                                clear(`stop.${i}.minutes`);
                              }}
                              autoComplete="off"
                              maxLength={2}
                            />
                            <span aria-hidden="true">h</span>
                          </label>
                          <label className="rt-time__box">
                            <input
                              id={`rt-${r.key}-minutes`}
                              className="st-input"
                              inputMode="numeric"
                              value={r.minutes}
                              aria-label={`Minutes past the hour, 0 to 59`}
                              aria-invalid={timeErr ? true : undefined}
                              onChange={(e) => {
                                update(r.key, { minutes: e.target.value.replace(/\D/g, '').slice(0, 2) });
                                clear(`stop.${i}.minutes`);
                              }}
                              autoComplete="off"
                              maxLength={2}
                            />
                            <span aria-hidden="true">min</span>
                          </label>
                        </div>
                        {timeErr ? (
                          <p className="st-field__error" id={`rt-${r.key}-time-error`}>
                            <AlertIcon />
                            {timeErr}
                          </p>
                        ) : null}
                      </fieldset>
                    )}
                  </div>
                  <div className="rt-stop__tools">
                    <button
                      type="button"
                      className="st-iconbtn"
                      data-move="up"
                      disabled={!upOk || pending}
                      onClick={() => move(i, -1)}
                      aria-label={`Move ${where} up`}
                      title={locked ? 'Booked seats use this stop' : undefined}
                    >
                      <ArrowUpIcon />
                    </button>
                    <button
                      type="button"
                      className="st-iconbtn"
                      data-move="down"
                      disabled={!downOk || pending}
                      onClick={() => move(i, 1)}
                      aria-label={`Move ${where} down`}
                      title={locked ? 'Booked seats use this stop' : undefined}
                    >
                      <ArrowDownIcon />
                    </button>
                    <button
                      type="button"
                      className="st-iconbtn rt-stop__remove"
                      disabled={!removeOk || pending}
                      onClick={() => remove(i)}
                      aria-label={`Remove ${where}`}
                      title={locked ? 'Booked seats use this stop' : rows.length <= 2 ? 'A route needs two stops' : undefined}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="rt-add">
            <Button id="rt-add" icon={PlusIcon} onClick={add} disabled={rows.length >= MAX_STOPS || pending}>
              Add a stop
            </Button>
            <p className="st-field__hint">
              {rows.length >= MAX_STOPS ? `${MAX_STOPS} stops is the most.` : 'It goes at the end. Move it up with the arrows.'}
            </p>
          </div>
          <p className="sr-only" role="status">
            {said}
          </p>
        </FormSection>
  );

  const cityList = (
        <datalist id="rt-cities">
          {cities.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
  );

  /* ---------- the Stops card on its page: the whole route as one small form ---------- */
  if (editing) {
    return (
      <form ref={formRef} className="fp-form rt-form ic-form" onSubmit={onSubmit} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
        <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />
        {routeSection}
        {stopsSection}
        {cityList}
        <FormBar float={card ? 'never' : 'dirty'} state={barState({ pending, saved, dirty })} idle="Change what you need, then save">
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setName(lastSaved.name);
              setIsActive(lastSaved.isActive);
              setRows(lastSaved.rows);
              setErrors({});
              setSaid('Changes discarded');
              card?.close();
            }}
          >
            {card ? 'Cancel' : 'Discard'}
          </Button>
          <Button type="submit" variant="primary" icon={CheckIcon} loading={pending} disabled={!dirty}>
            {pending ? 'Saving' : 'Save changes'}
          </Button>
        </FormBar>
      </form>
    );
  }

  /* ---------- adding a route: the journey ---------- */
  const shownName = name.trim() || autoName;
  const journey = preview.length >= 2 ? preview[preview.length - 1].minutes : null;
  return (
    <FormLayout aside={aside} asideLabel="Route preview">
      <form ref={formRef} className="fp-form rt-form" onSubmit={onSubmit} noValidate aria-busy={pending || undefined}>
        <GuidedFrame g={g}>
          <Rail g={g} label="Adding a route" />
          <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />
          <Step g={g} id="stops">{stopsSection}</Step>
          <Step g={g} id="name">{routeSection}</Step>
          <Step g={g} id="check">
            <Ticket kind="Route ticket" title={shownName || 'New route'} sub="Fares are set per part of the route on the Fares page, once it is added." stamped={stamped} stamp="Added">
              <TicketPart
                g={g}
                step="stops"
                title={`${plural(rows.length, 'stop')}${journey !== null && journey > 0 ? `, ${formatDuration(journey)} end to end` : ''}`}
                rows={preview.map((p, i) => ({
                  label: i === 0 ? 'Start' : i === preview.length - 1 ? 'End' : `Stop ${i + 1}`,
                  value: `${p.city || 'No city'}, ${p.point || 'no point'}${i === 0 ? '' : p.minutes !== null ? `, ${formatDuration(p.minutes)} from the start` : ''}`,
                  blank: !p.city,
                  wide: true,
                }))}
              />
              <TicketPart g={g} step="name" title="Name" rows={[{ label: 'Route name', value: shownName || 'Not given', blank: !shownName, wide: true }]} />
            </Ticket>
          </Step>
          {cityList}
          <GuidedBar g={g} pending={pending} pendingLabel="Adding…" createLabel="Add route" createIcon={PlusIcon} cancelHref="/admin/routes" ready="Check the ticket, then add the route" />
        </GuidedFrame>
      </form>
    </FormLayout>
  );
}
