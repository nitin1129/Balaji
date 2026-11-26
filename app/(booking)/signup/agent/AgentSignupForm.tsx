'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { FieldError, PasswordInput, SubmitButton } from '@/components/auth/fields';
import { AlertIcon } from '@/components/auth/icons';
import { formatPhone } from '@/lib/format';
import { signUpAgentAction, type AgentSignupField, type AgentSignupState } from '@/lib/server/agent-actions';

const START: AgentSignupState = { done: false, phone: '', errors: {}, values: { name: '', phone: '', email: '', city: '', businessName: '', address: '' } };
const ORDER: AgentSignupField[] = ['name', 'phone', 'email', 'password', 'city', 'businessName', 'address'];

/** The agent's details. On success the form gives way to what happens next; nobody is signed in. */
export default function AgentSignupForm({ cities }: { cities: string[] }) {
  const [state, action, pending] = useActionState(signUpAgentAction, START);
  const [password, setPassword] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const { errors, values } = state;

  useEffect(() => {
    if (state.done) {
      doneRef.current?.focus();
      return;
    }
    const first = ORDER.find((field) => errors[field]);
    if (first) formRef.current?.querySelector<HTMLElement>(`#ag-${first}`)?.focus();
  }, [errors, state.done]);

  if (state.done) {
    const digits = state.phone.replace(/\D/g, '').slice(-10);
    return (
      <div className="ag-done" ref={doneRef} tabIndex={-1} role="status">
        <p>
          <strong>Thank you. Your details are with Bus Radio.</strong>
        </p>
        <p>We will call you on {digits.length === 10 ? formatPhone(digits) : state.phone} to check the number. Once we approve you, sign in with this phone and your password.</p>
        <a className="auth-btn auth-btn--go" href="/login">
          Go to sign in
        </a>
      </div>
    );
  }

  const describe = (field: AgentSignupField, hint?: string) => [errors[field] ? `ag-${field}-error` : null, hint].filter(Boolean).join(' ') || undefined;
  const input = (field: AgentSignupField, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, optional = false, hint?: string) => (
    <div className="auth-field">
      <label className="auth-label" htmlFor={`ag-${field}`}>
        {label}
        {optional ? <span className="ag-optional"> (optional)</span> : null}
      </label>
      <input
        className="auth-input"
        id={`ag-${field}`}
        name={field}
        defaultValue={values[field as keyof typeof values] ?? ''}
        aria-invalid={errors[field] ? true : undefined}
        aria-describedby={describe(field, hint ? `ag-${field}-hint` : undefined)}
        {...props}
      />
      {errors[field] ? (
        <FieldError id={`ag-${field}-error`} message={errors[field]} />
      ) : hint ? (
        <p className="auth-hint" id={`ag-${field}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );

  return (
    <form ref={formRef} className="auth-form" action={action} noValidate>
      <div className="ag-next">
        <p className="ag-next__title">What happens next</p>
        <ol>
          <li>We call you on this number to check it.</li>
          <li>The admin approves your account.</li>
          <li>You sign in and get the enquiries for your city.</li>
        </ol>
      </div>

      {errors.form ? (
        <p className="auth-alert" role="alert">
          <AlertIcon />
          {errors.form}
        </p>
      ) : null}

      <fieldset disabled={pending}>
        {input('name', 'Your full name', { type: 'text', autoComplete: 'name', required: true, maxLength: 191 })}
        {input('phone', 'Mobile number', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', required: true, maxLength: 32 }, false, 'You sign in with this number.')}
        {input('email', 'Email', { type: 'email', inputMode: 'email', autoComplete: 'email', autoCapitalize: 'none', spellCheck: false, maxLength: 191 }, true)}

        <div className="auth-field">
          <label className="auth-label" htmlFor="ag-password">
            Password
          </label>
          <PasswordInput
            id="ag-password"
            name="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={200}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={describe('password', 'ag-password-hint')}
          />
          {errors.password ? (
            <FieldError id="ag-password-error" message={errors.password} />
          ) : (
            <p className="auth-hint" id="ag-password-hint">
              At least 10 characters. A short sentence works well.
            </p>
          )}
        </div>

        {input('city', 'City you work in', { type: 'text', autoComplete: 'address-level2', required: true, maxLength: 128, list: 'ag-cities' }, false, 'You get the enquiries for buses boarding or dropping in this city.')}
        <datalist id="ag-cities">
          {cities.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {input('businessName', 'Shop or business name', { type: 'text', autoComplete: 'organization', maxLength: 191 }, true)}

        <div className="auth-field">
          <label className="auth-label" htmlFor="ag-address">
            Address<span className="ag-optional"> (optional)</span>
          </label>
          <textarea
            className="auth-input ag-textarea"
            id="ag-address"
            name="address"
            rows={3}
            maxLength={500}
            autoComplete="street-address"
            defaultValue={values.address}
            aria-invalid={errors.address ? true : undefined}
            aria-describedby={describe('address')}
          />
          <FieldError id="ag-address-error" message={errors.address} />
        </div>

        <SubmitButton pending={pending} label="Send my details" pendingLabel="Sending your details" />
      </fieldset>
    </form>
  );
}
