'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, InfoIcon } from '@/components/icons';
import { MIN_FARE_PAISE, SEAT_CLASSES, SEAT_CLASS_LABEL, fareKey, fillRest, type FareRow, type SeatClass } from '@/lib/domain/fares';
import { formatDuration } from '@/lib/domain/routes';
import { formatRupees } from '@/lib/format';
import { saveFaresAction, type FaresActionResult } from '@/lib/server/fare-actions';
import type { FareGrid, FarePair } from '@/lib/server/fares';
import Button from '../Button';
import { toast } from '../Toast';
import { useFormGuard, useSavedFlash } from '../formGuard';

/* The fares grid of one route (/admin/fares): a row per pair of stops, a column per seat class, each
   cell a price in whole rupees (blank = that part is not sold in that class). The full-route row
   comes first. "Fill the rest" works out every empty cell from the full-route fare by travel time
   (lib/domain/fares fillRest) and marks what it filled until saved. Enter and the arrow keys move
   between cells like a spreadsheet. Only the classes on this route's buses show, with a switch for
   the others. Leaving with unsaved changes asks first; a failed save keeps everything as typed. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const MAX_RUPEES = 99_999;

type Values = Record<string, string>;

const toText = (paise: number | null) => (paise === null ? '' : String(Math.round(paise / 100)));

/** What a cell says, in paise: null when blank, NaN when it is not a whole number of rupees. */
function paiseOf(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  return /^\d+$/.test(t) ? Number(t) * 100 : Number.NaN;
}

function problemOf(text: string): string | undefined {
  const p = paiseOf(text);
  if (p === null) return undefined;
  if (Number.isNaN(p)) return 'Whole rupees only';
  if (p < MIN_FARE_PAISE) return 'At least ₹10';
  if (p > MAX_RUPEES * 100) return 'Keep it under ₹1,00,000';
  return undefined;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function call(run: () => Promise<FaresActionResult>): Promise<FaresActionResult | null> {
  try {
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

export default function FareGridEditor({ grid }: { grid: FareGrid }) {
  const router = useRouter();
  const [saved, setSaved] = useState(grid.cells);
  const [values, setValues] = useState<Values>(() => Object.fromEntries(Object.entries(grid.cells).map(([k, v]) => [k, toText(v)])));
  const [filled, setFilled] = useState<Set<string>>(() => new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState('');
  const tableRef = useRef<HTMLTableElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  const first = grid.pairs[0]?.fromSeq ?? 0;
  const last = grid.pairs.length ? Math.max(...grid.pairs.map((p) => p.toSeq)) : 0;
  const fullPair = grid.pairs.find((p) => p.fromSeq === first && p.toSeq === last);
  const rows: FarePair[] = fullPair ? [fullPair, ...grid.pairs.filter((p) => p !== fullPair)] : grid.pairs;

  // a city the route calls at twice (two Chennai stops) is told apart by its point
  const twice = useMemo(() => {
    const seen = new Map<string, Set<string>>();
    for (const p of grid.pairs) {
      seen.set(p.fromCity, (seen.get(p.fromCity) ?? new Set()).add(p.fromPoint));
      seen.set(p.toCity, (seen.get(p.toCity) ?? new Set()).add(p.toPoint));
    }
    return new Set([...seen].filter(([, points]) => points.size > 1).map(([city]) => city));
  }, [grid.pairs]);
  const place = (city: string, point: string) => (twice.has(city) ? `${city}, ${point}` : city);

  /** Classes on the route's buses, plus any class that has a fare; every class when asked or when no bus runs it yet. */
  const hasAny = (cls: SeatClass) => grid.pairs.some((p) => (values[fareKey(p.fromSeq, p.toSeq, cls)] ?? '').trim() !== '');
  const busClasses = grid.classes.length ? grid.classes : SEAT_CLASSES;
  const columns = SEAT_CLASSES.filter((c) => showAll || busClasses.includes(c) || hasAny(c));
  const hidden = SEAT_CLASSES.filter((c) => !columns.includes(c));
  const canHide = SEAT_CLASSES.some((c) => !busClasses.includes(c) && !hasAny(c));

  const changedKeys = Object.keys(grid.cells).filter((k) => {
    const p = paiseOf(values[k] ?? '');
    return !(p === saved[k] || (p === null && saved[k] === null));
  });
  const dirty = changedKeys.length > 0;

  // leaving with unsaved fares asks first (in-app links too); Ctrl+S in the grid saves
  const rootRef = useRef<HTMLElement>(null);
  const [justSaved, markSaved] = useSavedFlash(`fares-${grid.routeId}`);
  useFormGuard({ dirty, root: rootRef, submit: () => void save() });

  function edit(key: string, text: string) {
    const clean = text.replace(/[,\s₹]/g, '').slice(0, 6);
    setValues((v) => ({ ...v, [key]: clean }));
    if (filled.has(key)) {
      setFilled((f) => {
        const next = new Set(f);
        next.delete(key);
        return next;
      });
    }
    if (errors[key] || errors.form) setErrors((e) => ({ ...e, [key]: '', form: '' }));
  }

  /** The cells as fare rows, for fillRest and for saving: only cells that hold a valid amount. */
  function typedRows(): FareRow[] {
    const out: FareRow[] = [];
    for (const p of grid.pairs) {
      for (const cls of SEAT_CLASSES) {
        const amount = paiseOf(values[fareKey(p.fromSeq, p.toSeq, cls)] ?? '');
        if (amount !== null && !Number.isNaN(amount)) out.push({ fromSeq: p.fromSeq, toSeq: p.toSeq, seatClass: cls, amountPaise: amount });
      }
    }
    return out;
  }

  function fill() {
    if (!fullPair) return;
    const typed = typedRows();
    const usable = columns.filter((c) => {
      const key = fareKey(fullPair.fromSeq, fullPair.toSeq, c);
      return paiseOf(values[key] ?? '') !== null && !problemOf(values[key] ?? '');
    });
    if (usable.length === 0) {
      setSaid('Type the full-route fares first. The rest are worked out from them.');
      tableRef.current?.querySelector<HTMLInputElement>('input[data-r="0"]')?.focus();
      return;
    }
    const typedKeys = new Set(typed.map((r) => fareKey(r.fromSeq, r.toSeq, r.seatClass)));
    const added = fillRest(grid.stops, typed).filter(
      (r) => usable.includes(r.seatClass) && !typedKeys.has(fareKey(r.fromSeq, r.toSeq, r.seatClass)),
    );
    // a cell with something unreadable in it is the admin's to fix, never overwritten
    const fresh = added.filter((r) => (values[fareKey(r.fromSeq, r.toSeq, r.seatClass)] ?? '').trim() === '');
    // blank cells fill can't reach: two stops with no travel time between them
    const freshKeys = new Set(fresh.map((r) => fareKey(r.fromSeq, r.toSeq, r.seatClass)));
    const leftBlank = grid.pairs.some((p) =>
      usable.some((c) => {
        const key = fareKey(p.fromSeq, p.toSeq, c);
        return (values[key] ?? '').trim() === '' && !freshKeys.has(key);
      }),
    );
    const noTime = 'Some parts have no travel time between their stops, so they were left blank.';
    if (fresh.length === 0) {
      setSaid(leftBlank ? noTime : 'Every cell already has a fare. Clear a cell to have it filled.');
      return;
    }
    setValues((v) => {
      const next = { ...v };
      for (const r of fresh) next[fareKey(r.fromSeq, r.toSeq, r.seatClass)] = toText(r.amountPaise);
      return next;
    });
    setFilled((f) => new Set([...f, ...fresh.map((r) => fareKey(r.fromSeq, r.toSeq, r.seatClass))]));
    setSaid(`Filled ${plural(fresh.length, 'fare')} by travel time, rounded to ₹10. Check them, then save.${leftBlank ? ` ${noTime}` : ''}`);
  }

  function discard() {
    setValues(Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, toText(v)])));
    setFilled(new Set());
    setErrors({});
    setSaid('Changes discarded');
  }

  async function save() {
    // nothing changed: nothing is sent, so nothing is rewritten or logged
    if (pending || !dirty) return;
    const local: Record<string, string> = {};
    for (const k of Object.keys(grid.cells)) {
      const problem = problemOf(values[k] ?? '');
      if (problem) local[k] = problem;
    }
    if (Object.keys(local).length > 0) {
      setErrors(local);
      requestAnimationFrame(() => noticeRef.current?.focus());
      return;
    }
    setPending(true);
    setErrors({});
    const result = await call(() => saveFaresAction(grid.routeId, { rows: typedRows(), stopIds: grid.stopIds }));
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      requestAnimationFrame(() => noticeRef.current?.focus());
      return;
    }
    setSaved(result.cells);
    setValues(Object.fromEntries(Object.entries(result.cells).map(([k, v]) => [k, toText(v)])));
    setFilled(new Set());
    setSaid('');
    markSaved();
    toast('Fares saved');
    router.refresh();
  }

  /** Spreadsheet keys: Enter and arrow up/down move a row, arrow left/right move a column at the text's edge. */
  function onKey(event: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) {
    const input = event.currentTarget;
    const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
    const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
    const whole = input.selectionStart === 0 && input.selectionEnd === input.value.length;
    let to: [number, number] | null = null;
    if (event.key === 'Enter') {
      event.preventDefault();
      to = event.shiftKey ? [r - 1, c] : [r + 1, c];
    } else if (event.key === 'ArrowDown') to = [r + 1, c];
    else if (event.key === 'ArrowUp') to = [r - 1, c];
    else if (event.key === 'ArrowLeft' && (atStart || whole)) to = [r, c - 1];
    else if (event.key === 'ArrowRight' && (atEnd || whole)) to = [r, c + 1];
    if (!to) return;
    const next = tableRef.current?.querySelector<HTMLInputElement>(`input[data-r="${to[0]}"][data-c="${to[1]}"]`);
    if (next) {
      event.preventDefault();
      next.focus();
      next.select();
    }
  }

  const cellErrors = Object.entries(errors).filter(([k, v]) => k !== 'form' && v);
  const formError = errors.form;

  return (
    <section ref={rootRef} className="st-panel fr-grid" aria-labelledby="fr-h-grid" data-fares-dirty={dirty || undefined}>
      <div className="fr-grid__head">
        <div>
          <h2 className="st-panel__title" id="fr-h-grid">
            {grid.routeName}
          </h2>
          <p className="fr-grid__desc">
            Type the full-route fares, then fill the rest: every other part is worked out by its travel time. Leave a fare blank to not sell that part.
          </p>
        </div>
        <div className="fr-grid__tools">
          {canHide || showAll ? (
            <button type="button" className="fr-toggle" aria-pressed={showAll} onClick={() => setShowAll((s) => !s)}>
              <span className="fr-toggle__box" aria-hidden="true">
                {showAll ? <CheckIcon /> : null}
              </span>
              Show every seat class
            </button>
          ) : null}
          <Button onClick={fill} disabled={pending || !fullPair}>
            Fill the rest
          </Button>
        </div>
      </div>

      <FareSummary
        from={fullPair ? place(fullPair.fromCity, fullPair.fromPoint) : null}
        to={fullPair ? place(fullPair.toCity, fullPair.toPoint) : null}
        classes={columns.map((c) => ({ label: SEAT_CLASS_LABEL[c], text: fullPair ? (values[fareKey(fullPair.fromSeq, fullPair.toSeq, c)] ?? '') : '' }))}
        set={Object.keys(grid.cells).filter((k) => columns.some((c) => k.endsWith(`-${c}`)) && paiseOf(values[k] ?? '') !== null).length}
        cells={rows.length * columns.length}
      />

      {formError || cellErrors.length > 0 ? (
        <div className="st-callout st-callout--danger fr-notice" ref={noticeRef} tabIndex={-1} role="alert">
          <AlertIcon />
          <span>
            {cellErrors.length > 0 ? `Fix ${plural(cellErrors.length, 'fare')} marked below to save.` : formError}
            {cellErrors.length > 0 && formError ? ` ${formError}` : ''}
          </span>
        </div>
      ) : said ? (
        <p className="st-callout st-callout--info fr-notice">
          <InfoIcon />
          <span>
            {said}
            {filled.size > 0 ? (
              <span className="fr-legend">
                <span className="fr-legend__swatch" aria-hidden="true" />
                Filled in, not saved yet
              </span>
            ) : null}
          </span>
        </p>
      ) : null}
      <p className="sr-only" role="status">
        {said}
      </p>

      <div className="fr-scroll" tabIndex={-1}>
        <table className="fr-table" ref={tableRef}>
          <caption className="sr-only">{`Fares for ${grid.routeName}, in rupees. Blank means not sold.`}</caption>
          <thead>
            <tr>
              <th scope="col" className="fr-pair">
                Part of the route
              </th>
              {columns.map((c) => (
                <th scope="col" key={c} className="fr-num">
                  {SEAT_CLASS_LABEL[c]}
                  {grid.classes.length && !grid.classes.includes(c) ? <span className="fr-th-note">Not on this route’s buses</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p, r) => {
              const isFull = p === fullPair;
              const from = place(p.fromCity, p.fromPoint);
              const to = place(p.toCity, p.toPoint);
              return (
                <tr key={`${p.fromSeq}-${p.toSeq}`} className={isFull ? 'is-full' : undefined}>
                  <th scope="row" className="fr-pair">
                    <span className="fr-pair__ends">
                      {from}
                      <span aria-hidden="true"> → </span>
                      <span className="sr-only"> to </span>
                      {to}
                    </span>
                    <span className="fr-pair__meta">
                      {isFull ? <span className="fr-pair__tag">Full route</span> : null}
                      {formatDuration(p.toMinutes - p.fromMinutes)}
                    </span>
                  </th>
                  {columns.map((cls, c) => {
                    const key = fareKey(p.fromSeq, p.toSeq, cls);
                    const err = errors[key];
                    const isFilled = filled.has(key);
                    return (
                      <td key={cls} className={`fr-cell${isFilled ? ' is-filled' : ''}`} data-invalid={err ? true : undefined}>
                        <label className="fr-money">
                          <span className="fr-money__sign" aria-hidden="true">
                            ₹
                          </span>
                          <input
                            id={`fr-${key}`}
                            className="fr-money__input"
                            inputMode="numeric"
                            autoComplete="off"
                            value={values[key] ?? ''}
                            placeholder="Not sold"
                            data-r={r}
                            data-c={c}
                            aria-label={`${SEAT_CLASS_LABEL[cls]}, ${from} to ${to}, in rupees`}
                            aria-invalid={err ? true : undefined}
                            aria-describedby={err ? `fr-${key}-error` : undefined}
                            disabled={pending}
                            onChange={(e) => edit(key, e.target.value)}
                            onFocus={(e) => e.target.select()}
                            onKeyDown={(e) => onKey(e, r, c)}
                          />
                        </label>
                        {err ? (
                          <span className="fr-cell__error" id={`fr-${key}-error`}>
                            {err}
                          </span>
                        ) : isFilled ? (
                          <span className="sr-only">Filled in</span>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {hidden.length > 0 ? (
        <p className="fr-hidden-note">
          {`${hidden.map((c) => SEAT_CLASS_LABEL[c]).join(' and ')} ${hidden.length === 1 ? 'is' : 'are'} hidden: no bus on this route has ${hidden.length === 1 ? 'it' : 'them'}.`}
        </p>
      ) : null}

      <div className="bp-savebar fr-savebar" data-dirty={dirty || pending || undefined}>
        <p className="bp-savebar__state" data-dirty={dirty || undefined} role="status">
          {pending ? 'Saving' : dirty ? `Unsaved changes to ${plural(changedKeys.length, 'fare')}` : justSaved ? 'Saved' : 'All fares saved'}
        </p>
        {dirty && !pending ? (
          <Button variant="ghost" onClick={discard}>
            Discard
          </Button>
        ) : null}
        <Button variant="primary" icon={CheckIcon} onClick={save} loading={pending} disabled={!dirty}>
          {pending ? 'Saving' : 'Save fares'}
        </Button>
      </div>
    </section>
  );
}

/** The route's fares in one line, as they stand in the grid: the full-route price per class, and how much is filled. */
function FareSummary({ from, to, classes, set, cells }: { from: string | null; to: string | null; classes: { label: string; text: string }[]; set: number; cells: number }) {
  if (!from || !to) return null;
  return (
    <div className="fr-sum">
      <p className="fr-sum__ends">
        {from}
        <span aria-hidden="true"> → </span>
        <span className="sr-only"> to </span>
        {to}
      </p>
      <dl className="fr-sum__list">
        {classes.map((c) => {
          const p = paiseOf(c.text);
          const ok = p !== null && !Number.isNaN(p);
          return (
            <div key={c.label}>
              <dt>{c.label}</dt>
              <dd className={ok ? undefined : 'is-blank'}>{ok ? formatRupees(p!) : 'Not sold'}</dd>
            </div>
          );
        })}
        <div>
          <dt>Filled</dt>
          <dd>{`${set} of ${cells}`}</dd>
        </div>
      </dl>
      <p className="sr-only" aria-live="polite">{`${set} of ${cells} fares filled`}</p>
    </div>
  );
}
