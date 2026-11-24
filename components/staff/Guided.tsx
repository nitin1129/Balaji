'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, type Icon } from '@/components/icons';
import Button from './Button';
import FormBar from './FormBar';
import Glyph, { type GlyphName } from './Glyphs';
import { mayCreate, submitWho } from './guidedRules';

/* The add pages as a short journey (Add a bus, staff, crew, a route): one step on screen at a
   time, the steps drawn as stops on a red route line with a small bus at the current stop, Back
   and Continue at the foot, and a last stop that shows everything as a printed ticket to check
   before Create.

   Every step stays in the page (only hidden), so what was typed is never lost and the form still
   submits as one. Continue waits until the step is ready: pressed early, it says what is missing
   and shows that step's problems. Enter continues; on the ticket it creates. Ctrl+S (the form
   guard) still creates at once, from any step: a problem found then opens the step it is on.

   useGuided(steps) holds where the person is; Rail, Step, GuidedBar, Ticket and ChoiceCards draw it. */

export type StepDef = {
  id: string;
  /** Its stop's name on the rail, one or two words. */
  label: string;
  /** What is still missing before Continue, or null when the step is ready. */
  need?: string | null;
  /** The error keys of the fields on this step: a server problem opens the step it belongs to. */
  fields?: string[];
};

export type Guided = ReturnType<typeof useGuided>;

export function useGuided(steps: StepDef[]) {
  const [at, setAt] = useState(0);
  /** Steps where Continue was pressed before they were ready: their problems show. */
  const [tried, setTried] = useState<ReadonlySet<string>>(() => new Set());
  /** After a move: the field to focus (a summary link), the error summary, or the step's heading. */
  const focusNext = useRef<string | null>(null);
  /** Counts moves, so a move to the step already open (a problem on it) still moves focus. */
  const [moves, setMoves] = useState(0);
  /** When the ticket was reached through Continue: a click in the next moment is not a Create. */
  const arrivedAt = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const last = steps.length - 1;
  const index = Math.min(at, last);
  const current = steps[index];

  const ready = (i: number) => steps.slice(0, i).every((s) => !s.need);
  /** Open step i, then focus `focus`: 'heading' (its title), 'summary' (the error summary) or a field id. */
  const go = useCallback((i: number, focus: string = 'heading') => {
    focusNext.current = focus;
    arrivedAt.current = null;
    setAt(i);
    setMoves((n) => n + 1);
  }, []);

  function next(): boolean {
    if (current.need) {
      setTried((t) => new Set(t).add(current.id));
      return false;
    }
    if (index < last) {
      go(index + 1);
      if (index + 1 === last) arrivedAt.current = Date.now();
    }
    return true;
  }

  function back() {
    if (index > 0) go(index - 1);
  }

  /**
   * The form's submit: Continue on a step, Create only on the ticket and only on purpose (see
   * guidedRules). `blocked` runs when Continue was pressed before the step was ready.
   */
  function submit(event: React.FormEvent<HTMLFormElement>, create: () => void, blocked?: () => void) {
    event.preventDefault();
    const who = submitWho((event.nativeEvent as SubmitEvent).submitter);
    if (index === last) {
      if (mayCreate({ isLast: true, who, arrivedAt: arrivedAt.current, now: Date.now() })) create();
      return;
    }
    if (!next()) blocked?.();
  }

  /** After a failed save: open the step holding the first problem and focus the error summary. */
  function showProblems(errors: Partial<Record<string, string>>) {
    const i = steps.findIndex((s) => (s.fields ?? []).some((f) => errors[f]));
    if (i >= 0) setTried((t) => new Set(t).add(steps[i].id));
    go(i >= 0 ? i : index, 'summary');
  }

  // after a move, focus the new step's heading (or the summary, or the field a summary link points at)
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const root = rootRef.current;
    const step = root?.querySelector<HTMLElement>(`[data-step="${steps[index].id}"]`);
    if (!step) return;
    if (target === 'summary') {
      const summary = root?.querySelector<HTMLElement>('.st-summary');
      if (summary) {
        summary.focus();
        summary.scrollIntoView({ block: 'center' });
        return;
      }
    } else if (target !== 'heading') {
      const el = document.getElementById(target);
      if (el) {
        el.focus();
        el.scrollIntoView({ block: 'center' });
        return;
      }
    }
    const heading = step.querySelector<HTMLElement>('h2');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
    // the rail and the step's top back in view, below the top bar
    const rail = root?.querySelector<HTMLElement>('.gd-rail');
    const top = (rail ?? step).getBoundingClientRect().top;
    if (top < 64 || top > window.innerHeight * 0.6) (rail ?? step).scrollIntoView({ block: 'start' });
  }, [index, moves, steps]);

  // a problem listed at the top of the form that points into a hidden step: open that step first
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('.st-summary a[href^="#"]');
      if (!link) return;
      const id = decodeURIComponent(link.getAttribute('href')!.slice(1));
      const el = document.getElementById(id);
      const step = el?.closest<HTMLElement>('[data-step]');
      if (!el || !step || !step.hidden) return;
      const i = steps.findIndex((s) => s.id === step.dataset.step);
      if (i < 0) return;
      event.preventDefault();
      event.stopPropagation();
      go(i, id);
    };
    root.addEventListener('click', onClick, true);
    return () => root.removeEventListener('click', onClick, true);
  }, [steps, go]);

  return {
    steps,
    at: index,
    current,
    isFirst: index === 0,
    isLast: index === last,
    /** Pressed Continue too early on this step: show its problems. */
    tried: (id: string) => tried.has(id),
    canReach: (i: number) => i <= index || ready(i),
    go,
    next,
    back,
    submit,
    showProblems,
    rootRef,
  };
}

/** The steps' wrapper: holds the rail, the steps and the bar, and gives the summary links their target. */
export function GuidedFrame({ g, children }: { g: Guided; children: React.ReactNode }) {
  return (
    <div className="gd" ref={g.rootRef}>
      {children}
    </div>
  );
}

/* ---------- the rail: stops on a route ---------- */

/** The boxy red-and-cream bus that rides the rail. */
function RailBus() {
  return (
    <svg className="gd-bus" viewBox="0 0 40 24" aria-hidden="true" focusable="false">
      <rect className="gd-bus__body" x="1.5" y="2" width="36" height="16" rx="3.5" />
      <path className="gd-bus__band" d="M1.5 11h36" />
      <rect className="gd-bus__win" x="5" y="5" width="7" height="4.5" rx="1" />
      <rect className="gd-bus__win" x="14" y="5" width="7" height="4.5" rx="1" />
      <rect className="gd-bus__win" x="23" y="5" width="7" height="4.5" rx="1" />
      <rect className="gd-bus__win gd-bus__front" x="32" y="5" width="3.5" height="7" rx="1" />
      <circle className="gd-bus__wheel" cx="10" cy="19.5" r="3" />
      <circle className="gd-bus__wheel" cx="29" cy="19.5" r="3" />
    </svg>
  );
}

export function Rail({ g, label = 'Steps' }: { g: Guided; label?: string }) {
  const n = g.steps.length;
  return (
    <nav className="gd-rail" aria-label={label} style={{ '--n': n, '--at': g.at } as React.CSSProperties}>
      <p className="gd-rail__count">
        <span>
          Stop {g.at + 1} of {n}
        </span>
        <span className="gd-rail__now">{g.current.label}</span>
      </p>
      <div className="gd-rail__track">
        <span className="gd-rail__line" aria-hidden="true">
          <span className="gd-rail__done" />
        </span>
        <span className="gd-rail__lane" aria-hidden="true">
          <RailBus />
        </span>
        <ol className="gd-rail__stops">
          {g.steps.map((s, i) => {
            const state = i < g.at ? 'done' : i === g.at ? 'here' : 'next';
            const reachable = g.canReach(i) && i !== g.at;
            return (
              <li key={s.id} className="gd-stop" data-state={state}>
                <button
                  type="button"
                  className="gd-stop__btn"
                  aria-current={i === g.at ? 'step' : undefined}
                  disabled={!reachable && i !== g.at}
                  onClick={() => (reachable ? g.go(i) : undefined)}
                >
                  <span className="gd-stop__dot" aria-hidden="true">
                    {state === 'done' ? <CheckIcon /> : null}
                  </span>
                  <span className="gd-stop__label">
                    <span className="sr-only">{`Stop ${i + 1}: `}</span>
                    {s.label}
                    {state === 'done' ? <span className="sr-only"> (done)</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}

/** One step's content: in the page always, on screen only when it is the current one. */
export function Step({ g, id, children, className }: { g: Guided; id: string; children: React.ReactNode; className?: string }) {
  const here = g.current.id === id;
  return (
    <div className={`gd-step${className ? ` ${className}` : ''}`} data-step={id} hidden={!here}>
      {children}
    </div>
  );
}

/* ---------- the bar: Back, Continue, Create ---------- */

export function GuidedBar({
  g,
  pending,
  pendingLabel,
  createLabel,
  createIcon,
  cancelHref,
  ready,
  extra,
}: {
  g: Guided;
  pending: boolean;
  /** "Creating", or a progress line ("Saving photo 2 of 3"). */
  pendingLabel: string;
  createLabel: string;
  createIcon: Icon;
  cancelHref: string;
  /** On the ticket: what the bar says while nothing is happening. */
  ready: string;
  /** More inside the bar (a live progress line for screen readers). */
  extra?: React.ReactNode;
}) {
  const need = g.current.need;
  const idle = g.isLast ? ready : (need ?? 'Ready to continue');
  return (
    <FormBar state={pending ? 'saving' : 'idle'} idle={idle} flag={!g.isLast && need && g.tried(g.current.id) ? 'need' : undefined}>
      {extra}
      {g.isFirst ? (
        <Button href={cancelHref} variant="ghost">
          Cancel
        </Button>
      ) : (
        <Button variant="ghost" icon={ArrowLeftIcon} onClick={g.back} disabled={pending}>
          Back
        </Button>
      )}
      {/* two buttons, never one node relabelled: a second click of a double-click on Continue lands on a new Create, which waits */}
      {g.isLast ? (
        <Button key="create" type="submit" variant="primary" icon={createIcon} loading={pending} data-guided="create">
          {pending ? pendingLabel : createLabel}
        </Button>
      ) : (
        <Button key="continue" type="submit" variant="primary" icon={ArrowRightIcon} iconEnd aria-disabled={need ? true : undefined} className="gd-continue" data-guided="continue">
          Continue
        </Button>
      )}
    </FormBar>
  );
}

/* ---------- the last stop: a printed ticket ---------- */

/** How long the stamp takes to come down: a page that moves on after a create waits this long. */
export function stampPause(): number {
  if (typeof window === 'undefined') return 0;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420;
}

export function Ticket({
  kind,
  title,
  sub,
  stamped,
  stamp,
  children,
}: {
  /** What kind of ticket it is, above the title: "Staff pass", "Bus papers". */
  kind: string;
  title: string;
  sub?: React.ReactNode;
  /** The record was made: the stamp comes down. */
  stamped: boolean;
  /** The stamp's word, like "Added". */
  stamp: string;
  children: React.ReactNode;
}) {
  return (
    <div className="gd-ticket-wrap">
    <section className="gd-ticket" aria-labelledby="gd-ticket-title" data-stamped={stamped || undefined}>
      <div className="gd-ticket__head">
        <span className="gd-ticket__brand">{kind}</span>
        <h2 className="gd-ticket__title" id="gd-ticket-title">
          {title}
        </h2>
        {sub ? <p className="gd-ticket__sub">{sub}</p> : null}
      </div>
      <div className="gd-ticket__body">{children}</div>
      <span className="gd-ticket__stub" aria-hidden="true">
        Bus Radio
      </span>
      <span className="gd-ticket__stamp" aria-hidden="true">
        {stamp}
      </span>
    </section>
    </div>
  );
}

/** One block of the ticket: what one step set, with a way back to change it. */
export function TicketPart({
  g,
  step,
  title,
  rows,
  children,
}: {
  g: Guided;
  step: string;
  title: string;
  rows: { label: string; value: React.ReactNode; blank?: boolean; wide?: boolean }[];
  children?: React.ReactNode;
}) {
  const i = g.steps.findIndex((s) => s.id === step);
  return (
    <div className="gd-part">
      <div className="gd-part__head">
        <h3 className="gd-part__title">{title}</h3>
        <button type="button" className="gd-part__edit" onClick={() => g.go(i)}>
          Edit<span className="sr-only">{` ${title.toLowerCase()}`}</span>
        </button>
      </div>
      <dl className="gd-part__rows">
        {rows.map((r) => (
          <div key={r.label} className={r.wide ? 'is-wide' : undefined}>
            <dt>{r.label}</dt>
            <dd className={r.blank ? 'is-blank' : undefined}>{r.value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}

/* ---------- big choices: ticket counters ---------- */

export type Choice<V extends string> = { value: V; title: string; text?: string; glyph?: GlyphName; /** A drawing of its own instead of a glyph. */ art?: React.ReactNode };

/** One choice from a few, as large cards with a drawing; the chosen one is stamped. Native radios. */
export function ChoiceCards<V extends string>({
  name,
  legend,
  hideLegend = false,
  value,
  options,
  onChange,
  error,
  firstId,
  hint,
  size = 'md',
}: {
  name: string;
  legend: string;
  hideLegend?: boolean;
  value: V | null;
  options: Choice<V>[];
  onChange: (value: V) => void;
  error?: string;
  /** The first radio's id: an error summary link lands on it. */
  firstId?: string;
  hint?: React.ReactNode;
  size?: 'md' | 'lg';
}) {
  const describedBy = [error ? `${name}-error` : '', hint ? `${name}-hint` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <fieldset className="st-field gd-choices-field" data-invalid={error ? true : undefined} aria-describedby={describedBy}>
      <legend className={hideLegend ? 'sr-only' : 'st-field__label'}>{legend}</legend>
      <div className="gd-choices" data-size={size} data-count={options.length}>
        {options.map((o, i) => (
          <label className="gd-choice" key={o.value}>
            <input
              id={i === 0 ? firstId : undefined}
              className="gd-choice__input"
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            <span className="gd-choice__card">
              <span className="gd-choice__art">{o.art ?? (o.glyph ? <Glyph name={o.glyph} /> : null)}</span>
              <span className="gd-choice__text">
                <span className="gd-choice__title">{o.title}</span>
                {o.text ? <span className="gd-choice__desc">{o.text}</span> : null}
              </span>
              <span className="gd-choice__stamp" aria-hidden="true">
                Selected
              </span>
            </span>
          </label>
        ))}
      </div>
      {error ? (
        <p className="st-field__error" id={`${name}-error`}>
          {error}
        </p>
      ) : null}
      {hint ? (
        <p className="st-field__hint" id={`${name}-hint`}>
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}
