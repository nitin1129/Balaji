'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { PasswordInput, SubmitButton } from '@/components/auth/fields';
import { AlertIcon } from '@/components/auth/icons';
import { signInAction, type SignInState } from '@/lib/server/auth-actions';

const START: SignInState = { error: null, identifier: '' };

export default function LoginForm({ next }: { next: string | null }) {
  const [state, action, pending] = useActionState(signInAction, START);
  const [forgot, setForgot] = useState(false);
  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const errorId = 'login-error';

  // after a failed try, put the cursor where the next attempt starts
  useEffect(() => {
    if (!state.error) return;
    (state.identifier ? passwordRef : identifierRef).current?.focus();
  }, [state]);

  const invalid = state.error ? true : undefined;
  const describedBy = state.error ? errorId : undefined;

  return (
    <form className="auth-form" action={action} noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}

      {state.error ? (
        <p className="auth-alert" id={errorId} role="alert">
          <AlertIcon />
          {state.error}
        </p>
      ) : null}

      <fieldset disabled={pending}>
        <div className="auth-field">
          <label className="auth-label" htmlFor="identifier">
            Email or phone
          </label>
          <input
            ref={identifierRef}
            className="auth-input"
            id="identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            maxLength={191}
            defaultValue={state.identifier}
            aria-describedby={describedBy}
            aria-invalid={invalid}
          />
        </div>

        <div className="auth-field">
          <div className="auth-field__head">
            <label className="auth-label" htmlFor="password">
              Password
            </label>
            <button
              className="auth-textbtn"
              type="button"
              aria-expanded={forgot}
              aria-controls="forgot-note"
              onClick={() => setForgot((f) => !f)}
            >
              Forgot password?
            </button>
          </div>
          <PasswordInput
            ref={passwordRef}
            id="password"
            name="password"
            autoComplete="current-password"
            required
            maxLength={200}
            aria-describedby={describedBy}
            aria-invalid={invalid}
          />
          <p className="auth-note" id="forgot-note" hidden={!forgot}>
            Ask the admin to set a new one for you. You can then sign in and carry on.
          </p>
        </div>

        <SubmitButton pending={pending} label="Sign in" pendingLabel="Signing in" />
      </fieldset>
    </form>
  );
}
