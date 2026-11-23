'use client';

import { forwardRef } from 'react';
import { AlertIcon, CheckIcon } from '@/components/icons';

/* The staff form vocabulary: a field (label above, the control, its error, then a hint), the
   error summary a form shows after a failed save, a switch and a segmented choice. Inputs and
   selects are plain elements with `st-input` / `st-select`, so they keep every native behaviour. */

export type ControlProps = { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true };

/** How many of a form grid's 12 columns a field takes on a wide form; phones always take all 12. */
export type Span = 3 | 4 | 5 | 6 | 7 | 8 | 12;

/** A labelled field. `children` gets the id, aria-describedby and aria-invalid to put on the control. */
export function Field({
  id,
  label,
  hint,
  error,
  optional = false,
  span,
  valid = false,
  children,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  error?: string;
  optional?: boolean;
  /** Its width in a form grid (FormSection): 6 pairs two short fields on one row. */
  span?: Span;
  /** Checked when the field was left and reads right: a small tick by the label. */
  valid?: boolean;
  children: (control: ControlProps) => React.ReactNode;
}) {
  const describedBy = [error ? `${id}-error` : '', hint ? `${id}-hint` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="st-field" data-invalid={error ? true : undefined} data-span={span} data-valid={valid && !error ? true : undefined}>
      <label className="st-field__label" htmlFor={id}>
        {label}
        {optional ? <span className="st-field__opt">Optional</span> : null}
        {valid && !error ? (
          <span className="st-field__ok">
            <CheckIcon />
            <span className="sr-only">Looks right</span>
          </span>
        ) : null}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <p className="st-field__error" id={`${id}-error`}>
          <AlertIcon />
          {error}
        </p>
      ) : null}
      {hint ? (
        <p className="st-field__hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * What stops a save, listed at the top of the form: each problem links to its field. The form
 * focuses this after a failed save, so a screen reader hears it and a keyboard user is close.
 * `form` is a problem with no field (e.g. no connection); it is shown on its own.
 */
export const ErrorSummary = forwardRef<
  HTMLDivElement,
  { errors: Partial<Record<string, string>>; fields: { key: string; id: string; label: string }[] }
>(function ErrorSummary({ errors, fields }, ref) {
  const listed = fields.filter((f) => errors[f.key]);
  const general = errors.form;
  if (listed.length === 0 && !general) return null;

  const title = listed.length === 0 ? general : listed.length === 1 ? 'Fix this to save' : `Fix these ${listed.length} things to save`;

  return (
    <div className="st-summary" ref={ref} tabIndex={-1} aria-labelledby="st-summary-title">
      <AlertIcon />
      <div>
        <p className="st-summary__title" id="st-summary-title">
          {title}
        </p>
        {listed.length > 0 ? (
          <ul className="st-summary__list">
            {listed.map((f) => (
              <li key={f.key}>
                <a
                  href={`#${f.id}`}
                  onClick={(event) => {
                    const el = document.getElementById(f.id);
                    if (!el) return;
                    event.preventDefault();
                    el.focus();
                    el.scrollIntoView({ block: 'center' });
                  }}
                >
                  {f.label}: {errors[f.key]}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {listed.length > 0 && general ? <p className="st-summary__note">{general}</p> : null}
      </div>
    </div>
  );
});

/** An on/off setting that saves with the form: a switch with its label and hint beside it. */
export function Switch({
  id,
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="st-switch-row">
      <button
        id={id}
        type="button"
        role="switch"
        className="st-switch"
        aria-checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className="st-switch__track">
          <span className="st-switch__thumb" />
        </span>
      </button>
      <div className="st-switch-row__text">
        <label className="st-field__label" htmlFor={id}>
          {label}
        </label>
        {hint ? (
          <p className="st-field__hint" id={`${id}-hint`}>
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** One choice from a few, side by side: native radio buttons, so arrow keys move between them. */
export function Segmented<V extends string>({
  name,
  legend,
  value,
  options,
  onChange,
  hint,
  hideLegend = false,
  span,
}: {
  name: string;
  legend: string;
  /** When a heading right above already says it: the legend is then for screen readers only. */
  hideLegend?: boolean;
  value: V;
  options: { value: V; label: string }[];
  onChange: (value: V) => void;
  hint?: React.ReactNode;
  span?: Span;
}) {
  return (
    <fieldset className="st-field st-seg-field" data-span={span} aria-describedby={hint ? `${name}-hint` : undefined}>
      <legend className={hideLegend ? 'sr-only' : 'st-field__label'}>{legend}</legend>
      <div className="st-seg">
        {options.map((o) => (
          <label className="st-seg__opt" key={o.value}>
            <input
              className="st-seg__input"
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            <span className="st-seg__label">{o.label}</span>
          </label>
        ))}
      </div>
      {hint ? (
        <p className="st-field__hint" id={`${name}-hint`}>
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}
