'use client';

import { NUMBER_LIMITS } from '@/lib/domain/settings';
import type { Settings } from '@/lib/server/settings';
import { Field } from '../Field';
import SettingsCard, { fromSaved } from './SettingsCard';

/* How long the agents of a city have to claim a customer's enquiry before it goes to the ticket
   team: the usual time, and a shorter one when the customer travels today or tomorrow. */

type Key = 'enquiryClaimMinutes' | 'enquiryClaimMinutesSoon';

const whole = (typed: string, fallback: number) => (/^\d{1,3}$/.test(typed) ? Number(typed) : fallback);

function Minutes({ k, label, hint, value, error, busy, onChange }: { k: Key; label: string; hint: string; value: string; error?: string; busy: boolean; onChange: (v: string) => void }) {
  return (
    <Field id={`set-routing-${k}`} label={label} error={error} hint={hint}>
      {(c) => (
        <div className="set-affix">
          <input {...c} className="st-input set-affix__input" inputMode="numeric" autoComplete="off" maxLength={3} value={value} disabled={busy} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
          <span className="set-affix__unit" aria-hidden="true">
            minutes
          </span>
        </div>
      )}
    </Field>
  );
}

export default function RoutingCard({ settings }: { settings: Settings }) {
  const initial = { enquiryClaimMinutes: String(fromSaved(settings, 'enquiryClaimMinutes')), enquiryClaimMinutesSoon: String(fromSaved(settings, 'enquiryClaimMinutesSoon')) };
  return (
    <SettingsCard
      id="set-routing"
      group="routing"
      title="Enquiries to agents"
      description="A customer’s enquiry goes first to the agents of the boarding or drop city. If none claims it in time, the ticket team gets it."
      initial={initial}
      savedText={(s) => `Saved. Agents have ${s.enquiryClaimMinutes} minutes, or ${s.enquiryClaimMinutesSoon} for travel today or tomorrow.`}
      preview={(d) => {
        const normal = whole(d.enquiryClaimMinutes as string, settings.enquiryClaimMinutes);
        const soon = whole(d.enquiryClaimMinutesSoon as string, settings.enquiryClaimMinutesSoon);
        return (
          <figure className="set-preview" aria-label="Preview: what happens to an enquiry">
            <figcaption className="set-preview__label">What happens to an enquiry</figcaption>
            <div className="set-preview__body">
              <ul className="set-lines">
                <li>Agents of the boarding or drop city have {normal} minutes to claim it.</li>
                <li>For travel today or tomorrow, they have {soon} minutes.</li>
                <li>No agent for those cities, or “Chat with our team”: it goes straight to the team.</li>
              </ul>
            </div>
          </figure>
        );
      }}
    >
      {({ draft, set, errors, busy }) => (
        <div className="set-pair">
          <Minutes
            k="enquiryClaimMinutes"
            label="Agents have"
            hint={`${NUMBER_LIMITS.enquiryClaimMinutes.min} to ${NUMBER_LIMITS.enquiryClaimMinutes.max} minutes.`}
            value={draft.enquiryClaimMinutes as string}
            error={errors.enquiryClaimMinutes}
            busy={busy}
            onChange={(v) => set('enquiryClaimMinutes', v)}
          />
          <Minutes
            k="enquiryClaimMinutesSoon"
            label="Travel today or tomorrow"
            hint="No longer than the usual time."
            value={draft.enquiryClaimMinutesSoon as string}
            error={errors.enquiryClaimMinutesSoon}
            busy={busy}
            onChange={(v) => set('enquiryClaimMinutesSoon', v)}
          />
        </div>
      )}
    </SettingsCard>
  );
}
