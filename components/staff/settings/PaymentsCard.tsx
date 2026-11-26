'use client';

import { NUMBER_LIMITS } from '@/lib/domain/settings';
import type { Settings } from '@/lib/server/settings';
import { Field, Switch } from '../Field';
import SettingsCard from './SettingsCard';

/* UPI payments: rotation between the UPI IDs (the same switch as on the UPI IDs page) and how long a
   hold is kept once the customer sends a payment screenshot. */

export default function PaymentsCard({ settings }: { settings: Settings }) {
  const { min, max } = NUMBER_LIMITS.proofHoldMinutes;
  return (
    <SettingsCard
      id="set-payments"
      group="payments"
      title="UPI payments"
      description="How pay requests pick a UPI ID, and how long seats stay held while a payment screenshot is checked."
      initial={{ upiRotation: settings.upiRotation, proofHoldMinutes: String(settings.proofHoldMinutes) }}
      savedText={(s) => `Saved. ${s.upiRotation ? 'Pay requests take turns between UPI IDs' : 'Pay requests use the first UPI ID'}.`}
      preview={(d) => {
        const n = /^\d+$/.test(String(d.proofHoldMinutes)) ? Number(d.proofHoldMinutes) : settings.proofHoldMinutes;
        return (
          <figure className="set-preview" aria-label="Preview: when a screenshot arrives">
            <figcaption className="set-preview__label">When a screenshot arrives</figcaption>
            <div className="set-preview__body">
              <p className="set-muted">
                {n === 0 ? 'The hold keeps its own time: staff must check before it runs out.' : `The seats stay held for at least ${n} minutes from the screenshot, once per booking.`}
              </p>
            </div>
          </figure>
        );
      }}
    >
      {({ draft, set, errors, busy }) => (
        <>
          <Switch
            id="set-payments-upiRotation"
            label="Take turns between UPI IDs"
            hint="Each new pay request uses the active UPI ID used least recently. Off: always the first in the list."
            checked={Boolean(draft.upiRotation)}
            disabled={busy}
            onChange={(on) => set('upiRotation', on)}
          />
          <Field id="set-payments-proofHoldMinutes" label="Keep seats while a screenshot is checked" error={errors.proofHoldMinutes} hint={`${min} to ${max} minutes. 0 keeps the hold’s own time.`}>
            {(c) => (
              <div className="set-affix">
                <input
                  {...c}
                  className="st-input set-affix__input"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={3}
                  value={draft.proofHoldMinutes as string}
                  disabled={busy}
                  onChange={(e) => set('proofHoldMinutes', e.target.value.replace(/\D/g, ''))}
                />
                <span className="set-affix__unit" aria-hidden="true">
                  minutes
                </span>
              </div>
            )}
          </Field>
        </>
      )}
    </SettingsCard>
  );
}
