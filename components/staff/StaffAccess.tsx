'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon, KeyIcon, LockIcon } from '@/components/icons';
import { crewTripsAheadNote } from '@/lib/format';
import { resetStaffPasswordAction, setStaffStatusAction } from '@/lib/server/staff-actions';
import Badge from './Badge';
import Button from './Button';
import PasswordField, { CopyButton } from './PasswordField';
import { callAction } from './StaffForm';
import { toast } from './Toast';
import { useFormGuard } from './formGuard';

/* The two account panels under a staff member's details: set a new password, and disable or
   enable the account. Disabling asks once, in place, and says what happens. */

type Member = { id: number; name: string; status: 'active' | 'disabled' };

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * Set a new password; afterwards it is shown once with Copy, then gone. It signs them out
 * everywhere. On your own account that includes you, on your next click, so the page is not
 * refreshed: the new password stays on screen until you have copied it.
 */
export function PasswordPanel({ member, isSelf = false }: { member: Member; isSelf?: boolean }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // a typed new password not yet set is an unsaved change like any other
  useFormGuard({ dirty: done === null && password !== '', root: formRef });

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(undefined);
    const result = await callAction(() => resetStaffPasswordAction(member.id, password));
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setError(result.errors.password ?? result.errors.form ?? Object.values(result.errors)[0]);
      return;
    }
    toast(isSelf ? 'New password set' : `New password set for ${firstName(member.name)}`);
    setDone(password);
    setPassword('');
  }

  return (
    <section className="fp-sec" aria-labelledby="sf-h-newpass" id="sf-h-newpass-sec">
      <div className="fp-sec__head">
        <div className="fp-sec__text">
          <h2 className="fp-sec__title" id="sf-h-newpass">
            Password
          </h2>
          <p className="fp-sec__desc">
            For when they forget it. The old one stops working and they are signed out everywhere.
          </p>
        </div>
      </div>
      <div className="fp-sec__body">
        {done ? (
          <div className="st-callout st-callout--success sf-newpass">
            <p ref={doneRef} tabIndex={-1}>
              {isSelf ? (
                <>
                  <strong>New password set.</strong> Copy it now. You are signed out on your next click and sign in again with it.
                </>
              ) : (
                <>
                  <strong>New password set.</strong> {firstName(member.name)} is signed out everywhere. Copy it now and share it with
                  them. It is not shown again.
                </>
              )}
            </p>
            <p className="sf-done__secret">{done}</p>
            <div className="sf-newpass__actions">
              <CopyButton text={done} />
              <Button size="sm" variant="ghost" onClick={() => setDone(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form ref={formRef} onSubmit={save} noValidate className="sf-inline-form">
            <PasswordField
              id="sf-newpass"
              label="New password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                setError(undefined);
              }}
              error={error}
              forWhom={member.name}
            />
            <div>
              <Button type="submit" icon={KeyIcon} loading={pending}>
                {pending ? 'Setting password' : 'Set new password'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/**
 * Disable or enable the account. Disabling shows an inline confirmation first; it is refused
 * for your own account and for the only active admin, with the reason shown instead of a button.
 * A conductor's `tripsAhead` (trips still to come they are on) is said in the confirmation.
 */
export function AccessPanel({ member, isSelf, onlyAdmin, tripsAhead = 0 }: { member: Member; isSelf: boolean; onlyAdmin: boolean; tripsAhead?: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const active = member.status === 'active';
  const first = firstName(member.name);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  async function change(status: 'active' | 'disabled') {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await callAction(() => setStaffStatusAction(member.id, status));
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setError(Object.values(result.errors)[0] ?? 'Not saved. Try again.');
      return;
    }
    setConfirming(false);
    toast(status === 'disabled' ? `${first}’s account disabled` : `${first}’s account enabled`);
    router.refresh();
  }

  const blocked = active ? (isSelf ? 'You can’t disable your own account.' : onlyAdmin ? 'This is the only active admin. Add another admin before disabling this one.' : null) : null;

  return (
    <section className="fp-sec" aria-labelledby="sf-h-access" id="sf-h-access-sec">
      <div className="fp-sec__head">
        <div className="fp-sec__text">
          <h2 className="fp-sec__title" id="sf-h-access">
            Access
          </h2>
          <p className="fp-sec__desc">Switch the account off when someone leaves, instead of sharing it.</p>
        </div>
      </div>
      <div className="fp-sec__body">
        <div className="sf-access">
          {active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
          <p className="sf-access__text">
            {isSelf
              ? 'This is your account.'
              : active
                ? `${first} can sign in.`
                : `${first} can’t sign in. Their bookings and history are kept.`}
          </p>
        </div>

        {blocked ? (
          <p className="st-field__hint sf-access__blocked">
            <LockIcon />
            {blocked}
          </p>
        ) : active && confirming ? (
          <div
            className="st-callout st-callout--danger sf-confirm"
            role="group"
            aria-labelledby="sf-confirm-text"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setConfirming(false);
                requestAnimationFrame(() => openRef.current?.focus());
              }
            }}
          >
            <p id="sf-confirm-text">
              <strong>Disable {first}’s account?</strong> They are signed out at once and can’t sign in until an admin enables it again.
            </p>
            {crewTripsAheadNote(tripsAhead, first) ? <p className="sf-confirm__note">{crewTripsAheadNote(tripsAhead, first)}</p> : null}
            <div className="sf-confirm__actions">
              <Button variant="danger" className="st-btn--danger-solid" loading={pending} onClick={() => change('disabled')}>
                {pending ? 'Disabling' : 'Disable account'}
              </Button>
              <button
                ref={cancelRef}
                type="button"
                className="st-btn st-btn--ghost st-btn--md"
                disabled={pending}
                onClick={() => {
                  setConfirming(false);
                  requestAnimationFrame(() => openRef.current?.focus());
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : active ? (
          <div>
            <button ref={openRef} type="button" className="st-btn st-btn--danger st-btn--md" onClick={() => setConfirming(true)}>
              Disable account
            </button>
          </div>
        ) : (
          <div>
            <Button loading={pending} onClick={() => change('active')}>
              {pending ? 'Enabling' : 'Enable account'}
            </Button>
          </div>
        )}

        {error ? (
          <p className="st-field__error" role="alert">
            <AlertIcon />
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
