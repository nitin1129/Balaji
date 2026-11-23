'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon } from '@/components/icons';
import { setCrewStatusAction } from '@/lib/server/crew-actions';
import Badge from '../Badge';
import Button from '../Button';
import { toast } from '../Toast';
import { callCrewAction, firstName } from './CrewForm';

/* Under a driver's or cleaner's details: disable them when they leave, or enable them again.
   Disabling asks once, in place, and says what happens; nothing is deleted. */

type Member = { id: number; name: string; role: 'driver' | 'cleaner'; status: 'active' | 'disabled' };

export default function CrewStatus({ member }: { member: Member }) {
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

  const close = () => {
    setConfirming(false);
    requestAnimationFrame(() => openRef.current?.focus());
  };

  async function change(status: 'active' | 'disabled') {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await callCrewAction(() => setCrewStatusAction(member.id, status));
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setError(Object.values(result.errors)[0] ?? 'Not saved. Try again.');
      return;
    }
    setConfirming(false);
    toast(status === 'disabled' ? `${first} disabled` : `${first} enabled`);
    router.refresh();
  }

  return (
    <section className="st-panel sf-form" aria-labelledby="cw-h-status">
      <div className="sf-section">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="cw-h-status">
            Status
          </h2>
          <p className="sf-section__desc">Disable someone who has left. The trips they worked keep their name.</p>
        </div>
        <div className="sf-section__body">
          <div className="sf-access">
            {active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}
            <p className="sf-access__text">
              {active ? `${first} can be put on routes and trips.` : `${first} is not offered for routes or trips.`}
            </p>
          </div>

          {active && confirming ? (
            <div
              className="st-callout st-callout--danger sf-confirm"
              role="group"
              aria-labelledby="cw-confirm-text"
              onKeyDown={(e) => {
                if (e.key === 'Escape') close();
              }}
            >
              <p id="cw-confirm-text">
                <strong>Disable {first}?</strong> They are no longer offered when you allocate a bus or change a trip’s crew. You can
                enable them again at any time.
              </p>
              <div className="sf-confirm__actions">
                <Button variant="danger" className="st-btn--danger-solid" loading={pending} onClick={() => change('disabled')}>
                  {pending ? 'Disabling' : `Disable ${member.role}`}
                </Button>
                <button ref={cancelRef} type="button" className="st-btn st-btn--ghost st-btn--md" disabled={pending} onClick={close}>
                  Cancel
                </button>
              </div>
            </div>
          ) : active ? (
            <div>
              <button ref={openRef} type="button" className="st-btn st-btn--danger st-btn--md" onClick={() => setConfirming(true)}>
                Disable {member.role}
              </button>
            </div>
          ) : (
            <div>
              <Button loading={pending} onClick={() => change('active')}>
                {pending ? 'Enabling' : `Enable ${member.role}`}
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
      </div>
    </section>
  );
}
