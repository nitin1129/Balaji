'use client';

import { forwardRef, useState } from 'react';
import { AlertIcon } from './icons';

/** The message under a field that has a problem. Its id goes in the input's aria-describedby. */
export function FieldError({ id, message }: { id: string; message?: string | null }) {
  if (!message) return null;
  return (
    <p className="auth-field-error" id={id}>
      <AlertIcon />
      {message}
    </p>
  );
}

/** A password box with a Show / Hide button inside it. Every other prop goes to the input. */
export const PasswordInput = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { id: string }>(
  function PasswordInput({ id, disabled, className = '', ...rest }, ref) {
    const [shown, setShown] = useState(false);
    return (
      <div className="auth-control">
        <input
          {...rest}
          ref={ref}
          id={id}
          type={shown ? 'text' : 'password'}
          className={`auth-input auth-input--with-toggle ${className}`.trim()}
          disabled={disabled}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <button
          className="auth-toggle"
          type="button"
          aria-controls={id}
          aria-pressed={shown}
          disabled={disabled}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? 'Hide' : 'Show'}
          <span className="sr-only"> password</span>
        </button>
      </div>
    );
  },
);

/** The form's main button: a spinner and the pending label while the form is on its way. */
export function SubmitButton({ pending, label, pendingLabel }: { pending: boolean; label: string; pendingLabel: string }) {
  return (
    <button className="auth-btn auth-btn--go" type="submit" disabled={pending} aria-disabled={pending}>
      {pending ? <span className="auth-spinner" aria-hidden="true" /> : null}
      <span>{pending ? pendingLabel : label}</span>
    </button>
  );
}
