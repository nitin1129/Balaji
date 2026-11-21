'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { FieldError, PasswordInput, SubmitButton } from '@/components/auth/fields';
import { AlertIcon } from '@/components/auth/icons';
import { signUpAction, type SignUpState } from '@/lib/server/auth-actions';

const START: SignUpState = { errors: {}, values: { name: '', phone: '', email: '' } };
const ORDER = ['name', 'phone', 'email', 'password'] as const;

export default function SignupForm({ next }: { next: string | null }) {
  const [state, action, pending] = useActionState(signUpAction, START);
  // kept on this side, so a problem with another field never empties the password box
  const [password, setPassword] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const { errors, values } = state;

  // after a failed try, put the cursor on the first field that needs fixing
  useEffect(() => {
    const first = ORDER.find((field) => errors[field]);
    if (first) formRef.current?.querySelector<HTMLInputElement>(`#signup-${first}`)?.focus();
  }, [errors]);

  const describe = (field: (typeof ORDER)[number], hint?: string) =>
    [errors[field] ? `signup-${field}-error` : null, hint].filter(Boolean).join(' ') || undefined;

  return (
    <form ref={formRef} className="auth-form" action={action} noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}

      {errors.form ? (
        <p className="auth-alert" role="alert">
          <AlertIcon />
          {errors.form}
        </p>
      ) : null}

      <fieldset disabled={pending}>
        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-name">
            Full name
          </label>
          <input
            className="auth-input"
            id="signup-name"
            name="name"
            type="text"
            autoComplete="name"
            required
            maxLength={191}
            defaultValue={values.name}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describe('name')}
          />
          <FieldError id="signup-name-error" message={errors.name} />
        </div>

        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-phone">
            Mobile number
          </label>
          <input
            className="auth-input"
            id="signup-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            maxLength={32}
            defaultValue={values.phone}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={describe('phone')}
          />
          <FieldError id="signup-phone-error" message={errors.phone} />
        </div>

        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-email">
            Email
          </label>
          <input
            className="auth-input"
            id="signup-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            maxLength={191}
            defaultValue={values.email}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={describe('email')}
          />
          <FieldError id="signup-email-error" message={errors.email} />
        </div>

        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-password">
            Password
          </label>
          <PasswordInput
            id="signup-password"
            name="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={200}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={describe('password', 'signup-password-hint')}
          />
          {errors.password ? (
            <FieldError id="signup-password-error" message={errors.password} />
          ) : (
            <p className="auth-hint" id="signup-password-hint">
              At least 10 characters. A short sentence works well.
            </p>
          )}
        </div>

        <SubmitButton pending={pending} label="Create account" pendingLabel="Creating your account" />
      </fieldset>
    </form>
  );
}
