'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ClockIcon } from '@/components/icons';
import { HOLD_LIMITS } from '@/lib/domain/booking';
import { saveSettingsAction } from '@/lib/server/settings-actions';
import Button from './Button';
import { Field } from './Field';
import { toast } from './Toast';

/* Settings, the Booking card: how long staff hold seats before they are let go. Saves on its own;
   a wrong value says the range and keeps what was typed. */

const OFFLINE = 'Not saved. Check the connection and try again.';

export default function SettingsBooking({ holdMinutes }: { holdMinutes: number }) {
  const router = useRouter();
  const [value, setValue] = useState(String(holdMinutes));
  const [saved, setSaved] = useState(holdMinutes);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const dirty = value.trim() !== String(saved);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    let result;
    try {
      result = await saveSettingsAction({ holdMinutes: value.trim() === '' ? null : Number(value) });
    } catch {
      result = { ok: false as const, errors: { form: OFFLINE } };
    }
    setBusy(false);
    if (!result.ok) {
      setError(result.errors.holdMinutes ?? result.errors.form ?? 'Not saved');
      return;
    }
    setSaved(result.settings.holdMinutes);
    setValue(String(result.settings.holdMinutes));
    toast(`Holds now last ${result.settings.holdMinutes} minutes`);
    router.refresh();
  }

  return (
    <section className="st-panel set-card" aria-labelledby="set-booking">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="set-booking">
          <ClockIcon />
          Booking
        </h2>
      </div>
      <form className="st-panel__body set-form" onSubmit={save} noValidate>
        <Field
          id="set-hold"
          label="Hold seats for"
          error={error}
          hint={`From ${HOLD_LIMITS.min} to ${HOLD_LIMITS.max} minutes. Seats held and not paid for are let go after this. Holds already made keep their time.`}
        >
          {(c) => (
            <div className="set-affix">
              <input {...c} className="st-input set-affix__input" inputMode="numeric" maxLength={3} value={value} onChange={(e) => {
                  setValue(e.target.value.replace(/\D/g, ''));
                  setError(undefined);
                }} />
              <span className="set-affix__unit" aria-hidden="true">
                minutes
              </span>
            </div>
          )}
        </Field>
        <div className="set-actions">
          <Button type="submit" variant="primary" loading={busy} disabled={!dirty && !error}>
            Save
          </Button>
        </div>
      </form>
    </section>
  );
}
