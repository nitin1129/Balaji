'use client';

import { InfoIcon } from '@/components/icons';
import { addDays } from '@/lib/domain/documents';
import {
  NUMBER_LIMITS,
  TEXT_LIMITS,
  cleanSetting,
  cutoffSentence,
  escalationSentence,
  needHelp,
  ruleParts,
  type SettingKey,
} from '@/lib/domain/settings';
import { formatIstDate } from '@/lib/format';
import type { Settings } from '@/lib/server/settings';
import { Field, Switch } from '../Field';
import SettingsCard, { fromSaved } from './SettingsCard';

/* The admin's settings, one card per subject, each with what its values will look like where they
   show: the footer's "Need help?", when team sales close and requests escalate, what customers may
   ask for, and the notice and "Good to know" lines on the booking pages. */

type NumKey = keyof typeof NUMBER_LIMITS;

const pick = <K extends SettingKey>(s: Settings, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, fromSaved(s, k)]));

/** A whole number with its unit after it; the range is the hint. */
function NumberField({
  card,
  k,
  label,
  hint,
  value,
  error,
  busy,
  onChange,
}: {
  card: string;
  k: NumKey;
  label: string;
  hint?: string;
  value: string;
  error?: string;
  busy: boolean;
  onChange: (v: string) => void;
}) {
  const { min, max, unit } = NUMBER_LIMITS[k];
  return (
    <Field id={`${card}-${k}`} label={label} error={error} hint={hint ?? `${min} to ${max} ${unit}.`}>
      {(c) => (
        <div className="set-affix">
          <input
            {...c}
            className="st-input set-affix__input"
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            value={value}
            disabled={busy}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
          />
          <span className="set-affix__unit" aria-hidden="true">
            {unit}
          </span>
        </div>
      )}
    </Field>
  );
}

/** A typed number while it is a valid one, else the saved value: previews never show nonsense. */
function num(k: NumKey, typed: string, fallback: number): number {
  const r = cleanSetting(k, /^\d+$/.test(typed) ? Number(typed) : typed);
  return r.ok ? (r.value as number) : fallback;
}

export default function SettingsCards({ settings, today }: { settings: Settings; today: string }) {
  return (
    <div className="set-cards">
      <SettingsCard
        id="set-business"
        group="business"
        title="Business details"
        description="Shown to customers: the booking pages’ “Need help?” and, soon, the ticket."
        initial={pick(settings, ['businessName', 'supportPhone', 'supportEmail', 'officeAddress', 'gstin']) as Record<string, string>}
        savedText={() => 'Business details saved'}
        preview={(d) => {
          const shown = (k: 'supportPhone' | 'supportEmail' | 'officeAddress' | 'gstin' | 'businessName') => {
            const r = cleanSetting(k, d[k]);
            return r.ok ? r.value : null;
          };
          const help = needHelp({
            businessName: (shown('businessName') as string | null) ?? settings.businessName,
            supportPhone: shown('supportPhone') as string | null,
            supportEmail: shown('supportEmail') as string | null,
            officeAddress: shown('officeAddress') as string | null,
            gstin: shown('gstin') as string | null,
          });
          return (
            <Preview label="In the booking pages’ footer">
              {help ? (
                <div className="set-help">
                  <p className="set-help__title">Need help?</p>
                  <p className="set-help__lead">{help.name} is here for your trip.</p>
                  <ul className="set-help__ways">
                    {help.phone ? (
                      <li>
                        <span>Call</span> {help.phone.text}
                      </li>
                    ) : null}
                    {help.email ? (
                      <li>
                        <span>Write</span> {help.email.text}
                      </li>
                    ) : null}
                  </ul>
                  {help.address ? <p className="set-help__addr">{help.address}</p> : null}
                  {help.gstin ? <p className="set-help__gst">GSTIN {help.gstin}</p> : null}
                </div>
              ) : (
                <p className="set-muted">Nothing yet. “Need help?” shows once a phone or an email is set.</p>
              )}
            </Preview>
          );
        }}
      >
        {({ draft, set, errors, busy }) => (
          <>
            <Field id="set-business-businessName" label="Business name" error={errors.businessName}>
              {(c) => <input {...c} className="st-input" maxLength={TEXT_LIMITS.businessName.max} autoComplete="organization" value={draft.businessName as string} disabled={busy} onChange={(e) => set('businessName', e.target.value)} />}
            </Field>
            <div className="set-pair">
              <Field id="set-business-supportPhone" label="Support phone" optional error={errors.supportPhone}>
                {(c) => <input {...c} className="st-input" type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={draft.supportPhone as string} disabled={busy} onChange={(e) => set('supportPhone', e.target.value)} />}
              </Field>
              <Field id="set-business-supportEmail" label="Support email" optional error={errors.supportEmail}>
                {(c) => <input {...c} className="st-input" type="email" inputMode="email" autoComplete="off" maxLength={191} value={draft.supportEmail as string} disabled={busy} onChange={(e) => set('supportEmail', e.target.value)} />}
              </Field>
            </div>
            <Field id="set-business-officeAddress" label="Office address" optional error={errors.officeAddress} hint={`Up to ${TEXT_LIMITS.officeAddress} characters, on as many lines as it needs.`}>
              {(c) => (
                <textarea {...c} className="st-input st-textarea" rows={3} maxLength={TEXT_LIMITS.officeAddress + 20} value={draft.officeAddress as string} disabled={busy} onChange={(e) => set('officeAddress', e.target.value)} />
              )}
            </Field>
            <Field id="set-business-gstin" label="GSTIN" optional error={errors.gstin} hint="15 characters, like 33ABCDE1234F1Z5.">
              {(c) => <input {...c} className="st-input st-input--mono set-gstin" autoComplete="off" maxLength={20} value={draft.gstin as string} disabled={busy} onChange={(e) => set('gstin', e.target.value.toUpperCase())} />}
            </Field>
          </>
        )}
      </SettingsCard>

      <SettingsCard
        id="set-booking"
        group="booking"
        title="Booking rules"
        description="How staff hold and sell seats at the trip desk."
        initial={pick(settings, ['holdMinutes', 'staffMaxSeats', 'saleCutoffMinutes', 'requestEscalateMinutes', 'requestEscalateUrgentMinutes', 'requestUrgentHours']) as Record<string, string>}
        savedText={(s) => `Booking rules saved. Holds last ${s.holdMinutes} minutes.`}
        preview={(d) => (
          <Preview label="At the trip desk">
            <ul className="set-lines">
              <li>Seats on hold are let go after {num('holdMinutes', d.holdMinutes as string, settings.holdMinutes)} minutes unless paid for.</li>
              <li>One booking can have up to {num('staffMaxSeats', d.staffMaxSeats as string, settings.staffMaxSeats)} seats.</li>
              <li>{cutoffSentence(num('saleCutoffMinutes', d.saleCutoffMinutes as string, settings.saleCutoffMinutes))} The trip’s conductor sells until the drop stop.</li>
              <li>
                {escalationSentence({
                  requestEscalateMinutes: num('requestEscalateMinutes', d.requestEscalateMinutes as string, settings.requestEscalateMinutes),
                  requestEscalateUrgentMinutes: num('requestEscalateUrgentMinutes', d.requestEscalateUrgentMinutes as string, settings.requestEscalateUrgentMinutes),
                  requestUrgentHours: num('requestUrgentHours', d.requestUrgentHours as string, settings.requestUrgentHours),
                })}
              </li>
            </ul>
          </Preview>
        )}
      >
        {({ draft, set, errors, busy }) => (
          <>
            <div className="set-pair">
              <NumberField card="set-booking" k="holdMinutes" label="Hold seats for" value={draft.holdMinutes as string} error={errors.holdMinutes} busy={busy} onChange={(v) => set('holdMinutes', v)} hint="5 to 120 minutes. Holds already made keep their time." />
              <NumberField card="set-booking" k="staffMaxSeats" label="Seats in one booking" value={draft.staffMaxSeats as string} error={errors.staffMaxSeats} busy={busy} onChange={(v) => set('staffMaxSeats', v)} />
            </div>
            <NumberField
              card="set-booking"
              k="saleCutoffMinutes"
              label="Stop team sales before boarding"
              value={draft.saleCutoffMinutes as string}
              error={errors.saleCutoffMinutes}
              busy={busy}
              onChange={(v) => set('saleCutoffMinutes', v)}
              hint="0 to 180 minutes. 0 sells until the bus leaves. Payment for a hold that is still running is still taken."
            />
            <fieldset className="set-group">
              <legend className="set-group__legend">Seat requests the conductor has not answered</legend>
              <div className="set-trio">
                <NumberField card="set-booking" k="requestEscalateMinutes" label="Go to the team after" value={draft.requestEscalateMinutes as string} error={errors.requestEscalateMinutes} busy={busy} onChange={(v) => set('requestEscalateMinutes', v)} />
                <NumberField card="set-booking" k="requestEscalateUrgentMinutes" label="Or, close to boarding, after" value={draft.requestEscalateUrgentMinutes as string} error={errors.requestEscalateUrgentMinutes} busy={busy} onChange={(v) => set('requestEscalateUrgentMinutes', v)} />
                <NumberField card="set-booking" k="requestUrgentHours" label="Close to boarding means within" value={draft.requestUrgentHours as string} error={errors.requestUrgentHours} busy={busy} onChange={(v) => set('requestUrgentHours', v)} />
              </div>
            </fieldset>
          </>
        )}
      </SettingsCard>

      <SettingsCard
        id="set-enquiries"
        group="enquiries"
        title="Customer enquiries"
        description="What one customer can ask for on the booking pages."
        initial={pick(settings, ['enquiryMaxSeats', 'enquiryMaxOpenPerTrip', 'enquiryMaxOpenAhead', 'enquiryMaxPerDay', 'bookAheadDays']) as Record<string, string>}
        savedText={() => 'Customer enquiry limits saved'}
        preview={(d) => {
          const ahead = num('bookAheadDays', d.bookAheadDays as string, settings.bookAheadDays);
          const [y, m, dd] = addDays(today, ahead).split('-').map(Number);
          return (
            <Preview label="For customers">
              <ul className="set-lines">
                <li>Up to {num('enquiryMaxSeats', d.enquiryMaxSeats as string, settings.enquiryMaxSeats)} seats in one enquiry.</li>
                <li>
                  At most {num('enquiryMaxOpenPerTrip', d.enquiryMaxOpenPerTrip as string, settings.enquiryMaxOpenPerTrip)} open for one bus,{' '}
                  {num('enquiryMaxOpenAhead', d.enquiryMaxOpenAhead as string, settings.enquiryMaxOpenAhead)} for trips still to come, and{' '}
                  {num('enquiryMaxPerDay', d.enquiryMaxPerDay as string, settings.enquiryMaxPerDay)} sent in a day.
                </li>
                <li>
                  Search finds buses up to {ahead} days ahead: today, that is up to {formatIstDate(new Date(Date.UTC(y, m - 1, dd, 6)))}.
                </li>
              </ul>
            </Preview>
          );
        }}
      >
        {({ draft, set, errors, busy }) => (
          <>
            <div className="set-pair">
              <NumberField card="set-enquiries" k="enquiryMaxSeats" label="Seats in one enquiry" value={draft.enquiryMaxSeats as string} error={errors.enquiryMaxSeats} busy={busy} onChange={(v) => set('enquiryMaxSeats', v)} />
              <NumberField card="set-enquiries" k="bookAheadDays" label="Sell seats up to" value={draft.bookAheadDays as string} error={errors.bookAheadDays} busy={busy} onChange={(v) => set('bookAheadDays', v)} hint="7 to 365 days ahead." />
            </div>
            <fieldset className="set-group">
              <legend className="set-group__legend">Open enquiries one customer may have</legend>
              <div className="set-trio">
                <NumberField card="set-enquiries" k="enquiryMaxOpenPerTrip" label="For one bus" value={draft.enquiryMaxOpenPerTrip as string} error={errors.enquiryMaxOpenPerTrip} busy={busy} onChange={(v) => set('enquiryMaxOpenPerTrip', v)} />
                <NumberField card="set-enquiries" k="enquiryMaxOpenAhead" label="For trips still to come" value={draft.enquiryMaxOpenAhead as string} error={errors.enquiryMaxOpenAhead} busy={busy} onChange={(v) => set('enquiryMaxOpenAhead', v)} />
                <NumberField card="set-enquiries" k="enquiryMaxPerDay" label="Sent in 24 hours" value={draft.enquiryMaxPerDay as string} error={errors.enquiryMaxPerDay} busy={busy} onChange={(v) => set('enquiryMaxPerDay', v)} />
              </div>
            </fieldset>
          </>
        )}
      </SettingsCard>

      <SettingsCard
        id="set-site"
        group="site"
        title="Booking site"
        description="A notice over the search, and the “Good to know” lines on every bus’s page."
        initial={{ noticeOn: settings.noticeOn, noticeText: settings.noticeText ?? '', tripRules: settings.tripRules.join('\n') }}
        savedText={(s) => (s.noticeOn && s.noticeText ? 'Booking site saved. The notice is showing.' : 'Booking site saved')}
        preview={(d) => {
          const text = typeof d.noticeText === 'string' ? d.noticeText.replace(/\s+/g, ' ').trim() : '';
          const rules = String(d.tripRules)
            .split(/\r?\n/)
            .map((l) => l.replace(/\s+/g, ' ').trim())
            .filter(Boolean);
          return (
            <Preview label="On /book and /search, and on a bus’s page">
              {d.noticeOn && text ? (
                <div className="set-notice">
                  <InfoIcon />
                  <p>{text}</p>
                </div>
              ) : (
                <p className="set-muted">{d.noticeOn ? 'Type the notice to show it.' : 'No notice is showing.'}</p>
              )}
              {rules.length ? (
                <>
                  <p className="set-preview__sub">Good to know</p>
                  <ul className="set-rules">
                    {rules.slice(0, TEXT_LIMITS.tripRules.lines).map((r, i) => {
                      // as the bus page shows it: the first sentence in bold only when another follows
                      const { lead, rest } = ruleParts(r);
                      return (
                        <li key={i}>
                          {lead ? <strong>{lead}</strong> : null}
                          {lead ? ' ' : null}
                          {rest}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <p className="set-muted">No “Good to know” lines: the bus page leaves that part out.</p>
              )}
            </Preview>
          );
        }}
      >
        {({ draft, set, errors, busy }) => {
          const lines = String(draft.tripRules)
            .split(/\r?\n/)
            .filter((l) => l.trim()).length;
          const noticeLen = String(draft.noticeText).replace(/\s+/g, ' ').trim().length;
          return (
            <>
              <Switch id="set-site-noticeOn" label="Show a notice to customers" hint="Over the search on /book and the results on /search." checked={Boolean(draft.noticeOn)} disabled={busy} onChange={(on) => set('noticeOn', on)} />
              <Field
                id="set-site-noticeText"
                label="Notice"
                optional
                error={errors.noticeText ?? errors.noticeOn}
                hint={`${noticeLen} of ${TEXT_LIMITS.noticeText} characters. Plain words, one line, like “Pongal rush: book early, buses fill fast.”`}
              >
                {(c) => <input {...c} className="st-input" maxLength={TEXT_LIMITS.noticeText + 20} autoComplete="off" value={draft.noticeText as string} disabled={busy} onChange={(e) => set('noticeText', e.target.value)} />}
              </Field>
              <Field
                id="set-site-tripRules"
                label="Good to know"
                error={errors.tripRules}
                hint={`${lines} of ${TEXT_LIMITS.tripRules.lines} lines, one per line, up to ${TEXT_LIMITS.tripRules.chars} characters each. A line’s first sentence shows in bold when another follows it.`}
              >
                {(c) => <textarea {...c} className="st-input st-textarea set-rules-input" rows={7} value={draft.tripRules as string} disabled={busy} onChange={(e) => set('tripRules', e.target.value)} />}
              </Field>
            </>
          );
        }}
      </SettingsCard>
    </div>
  );
}

function Preview({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <figure className="set-preview" aria-label={`Preview: ${label}`}>
      <figcaption className="set-preview__label">{label}</figcaption>
      <div className="set-preview__body">{children}</div>
    </figure>
  );
}
