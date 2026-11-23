'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { CheckIcon } from '@/components/icons';
import { formatPhone } from '@/lib/format';
import { updateCrewProfileAction, type FileActionResult } from '@/lib/server/crew-actions';
import type { DocumentErrors } from '@/lib/server/crew-documents';
import type { CrewProfile, CrewRole } from '@/lib/server/crew';
import Button from '../Button';
import { ErrorSummary, Field } from '../Field';
import { toast } from '../Toast';

/* A driver's or cleaner's personal details, under their contact details: date of birth, blood
   group, date joined, address, someone to call in an emergency, the licence class (drivers) and
   notes. All optional, saved together. What was typed stays on a failed save. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Run a file action; a dropped connection comes back as a readable error, never a crash. */
export async function callFileAction(run: () => Promise<FileActionResult>): Promise<FileActionResult | null> {
  try {
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

type Values = {
  dob: string;
  bloodGroup: string;
  joinedOn: string;
  address: string;
  emergencyName: string;
  emergencyPhone: string;
  licenceClass: string;
  notes: string;
};

export default function CrewProfileForm({ crewId, role, profile, today }: { crewId: number; role: CrewRole; profile: CrewProfile; today: string }) {
  const router = useRouter();
  const [v, setV] = useState<Values>({
    dob: profile.dob ?? '',
    bloodGroup: profile.bloodGroup ?? '',
    joinedOn: profile.joinedOn ?? '',
    address: profile.address ?? '',
    emergencyName: profile.emergencyName ?? '',
    emergencyPhone: profile.emergencyPhone ? formatPhone(profile.emergencyPhone) : '',
    licenceClass: profile.licenceClass ?? '',
    notes: profile.notes ?? '',
  });
  const [errors, setErrors] = useState<DocumentErrors>({});
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  const set = (key: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = e.target.value;
    setV((old) => ({ ...old, [key]: value }));
    setErrors((old) => (old[key] || old.form ? { ...old, [key]: undefined, form: undefined } : old));
  };

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    const result = await callFileAction(() => updateCrewProfileAction(crewId, v));
    if (!result) return;
    setPending(false);
    if (!result.ok) {
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    toast('Personal details saved');
    router.refresh();
  }

  const summaryFields = [
    { key: 'dob', id: 'cp-dob', label: 'Date of birth' },
    { key: 'bloodGroup', id: 'cp-blood', label: 'Blood group' },
    { key: 'joinedOn', id: 'cp-joined', label: 'Date joined' },
    { key: 'address', id: 'cp-address', label: 'Address' },
    { key: 'emergencyName', id: 'cp-ename', label: 'Emergency contact' },
    { key: 'emergencyPhone', id: 'cp-ephone', label: 'Emergency phone' },
    { key: 'licenceClass', id: 'cp-class', label: 'Licence class' },
    { key: 'notes', id: 'cp-notes', label: 'Notes' },
  ];

  return (
    <form className="st-panel sf-form" onSubmit={save} noValidate aria-busy={pending || undefined}>
      <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

      <section className="sf-section" aria-labelledby="cp-h-personal">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="cp-h-personal">
            Personal details
          </h2>
          <p className="sf-section__desc">For their file and for the office. Fill in what you have.</p>
        </div>
        <div className="sf-section__body">
          <div className="cp-pair">
            <Field id="cp-dob" label="Date of birth" optional error={errors.dob}>
              {(c) => <input {...c} className="st-input" type="date" value={v.dob} onChange={set('dob')} max={today} min="1900-01-01" />}
            </Field>
            <Field id="cp-blood" label="Blood group" optional error={errors.bloodGroup}>
              {(c) => (
                <select {...c} className="st-select" value={v.bloodGroup} onChange={set('bloodGroup')}>
                  <option value="">Not known</option>
                  {BLOOD.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <Field id="cp-joined" label="Date joined" optional error={errors.joinedOn}>
            {(c) => <input {...c} className="st-input st-input--short" type="date" value={v.joinedOn} onChange={set('joinedOn')} max={today} />}
          </Field>
          <Field id="cp-address" label="Address" optional error={errors.address}>
            {(c) => <textarea {...c} className="st-input st-textarea" rows={3} value={v.address} onChange={set('address')} maxLength={500} autoComplete="off" />}
          </Field>
        </div>
      </section>

      <section className="sf-section" aria-labelledby="cp-h-emergency">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="cp-h-emergency">
            Emergency contact
          </h2>
          <p className="sf-section__desc">Who to call if something happens on the road.</p>
        </div>
        <div className="sf-section__body">
          <Field id="cp-ename" label="Name" optional error={errors.emergencyName} hint="And how they are related, like Lakshmi (wife).">
            {(c) => <input {...c} className="st-input" value={v.emergencyName} onChange={set('emergencyName')} maxLength={191} autoComplete="off" />}
          </Field>
          <Field id="cp-ephone" label="Mobile number" optional error={errors.emergencyPhone}>
            {(c) => (
              <input
                {...c}
                className="st-input st-input--short"
                type="tel"
                inputMode="tel"
                value={v.emergencyPhone}
                onChange={set('emergencyPhone')}
                maxLength={32}
                autoComplete="off"
              />
            )}
          </Field>
        </div>
      </section>

      <section className="sf-section" aria-labelledby="cp-h-more">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="cp-h-more">
            {role === 'driver' ? 'Licence class and notes' : 'Notes'}
          </h2>
          <p className="sf-section__desc">Anything the office should know.</p>
        </div>
        <div className="sf-section__body">
          {role === 'driver' ? (
            <Field id="cp-class" label="Licence class" optional error={errors.licenceClass} hint="As printed on the licence, like TRANSPORT or HGV, HPMV.">
              {(c) => (
                <input
                  {...c}
                  className="st-input st-input--short"
                  value={v.licenceClass}
                  onChange={set('licenceClass')}
                  maxLength={64}
                  autoCapitalize="characters"
                  spellCheck={false}
                  autoComplete="off"
                />
              )}
            </Field>
          ) : null}
          <Field id="cp-notes" label="Notes" optional error={errors.notes}>
            {(c) => <textarea {...c} className="st-input st-textarea" rows={3} value={v.notes} onChange={set('notes')} maxLength={1000} />}
          </Field>
        </div>
      </section>

      <div className="sf-actions">
        <Button type="submit" variant="primary" icon={CheckIcon} loading={pending}>
          {pending ? 'Saving' : 'Save personal details'}
        </Button>
      </div>
    </form>
  );
}
