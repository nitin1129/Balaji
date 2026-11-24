'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { CheckIcon } from '@/components/icons';
import { BAD_PHONE, normalizePhone } from '@/lib/domain/contact';
import { formatPhone } from '@/lib/format';
import { updateCrewProfileAction, type FileActionResult } from '@/lib/server/crew-actions';
import type { DocumentErrors } from '@/lib/server/crew-documents';
import type { CrewProfile, CrewRole } from '@/lib/server/crew';
import Button from '../Button';
import { ErrorSummary, Field } from '../Field';
import FormBar, { barState } from '../FormBar';
import { FormSection } from '../FormLayout';
import { toast } from '../Toast';
import { useFormGuard, useSavedFlash } from '../formGuard';
import { useEditCard } from '../EditCard';

/* A driver's or cleaner's personal details, on their page: date of birth, blood group, date joined,
   address, someone to call in an emergency, the licence class (drivers) and notes. All optional,
   saved together with their own bar. What was typed stays on a failed save. */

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
  // on the crew page it sits in the Personal card, which closes after a save or on Cancel
  const card = useEditCard();
  const [initial, setInitial] = useState<Values>(() => ({
    dob: profile.dob ?? '',
    bloodGroup: profile.bloodGroup ?? '',
    joinedOn: profile.joinedOn ?? '',
    address: profile.address ?? '',
    emergencyName: profile.emergencyName ?? '',
    emergencyPhone: profile.emergencyPhone ? formatPhone(profile.emergencyPhone) : '',
    licenceClass: profile.licenceClass ?? '',
    notes: profile.notes ?? '',
  }));
  const [v, setV] = useState<Values>(initial);
  const [errors, setErrors] = useState<DocumentErrors>({});
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, markSaved] = useSavedFlash(`crew-profile-${crewId}`);

  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  useFormGuard({ dirty, root: formRef });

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
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    // what was saved is the new starting point, tidied as the server stores it
    const line = (t: string) => t.trim().replace(/\s+/g, ' ');
    const stored = normalizePhone(v.emergencyPhone);
    const next: Values = {
      dob: v.dob,
      bloodGroup: v.bloodGroup.replace(/\s+/g, '').toUpperCase(),
      joinedOn: v.joinedOn,
      address: v.address
        .split(/\r?\n/)
        .map(line)
        .filter(Boolean)
        .join('\n'),
      emergencyName: line(v.emergencyName),
      emergencyPhone: v.emergencyPhone.trim() ? (stored ? formatPhone(stored) : v.emergencyPhone.trim()) : '',
      licenceClass: role === 'driver' ? line(v.licenceClass).toUpperCase() : '',
      notes: v.notes.trim(),
    };
    setInitial(next);
    setV(next);
    markSaved();
    toast('Personal details saved');
    // in its card: the card refreshes the page and closes once the saved values have landed
    if (card) card.close(true);
    else router.refresh();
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
    <form ref={formRef} className="fp-form" id="cp-form" onSubmit={save} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
      <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

      <FormSection id="cp-h-personal" title="Personal details" description="For their file and for the office. Fill in what you have.">
        <Field id="cp-dob" label="Date of birth" span={4} optional error={errors.dob}>
          {(c) => <input {...c} className="st-input" type="date" value={v.dob} onChange={set('dob')} max={today} min="1900-01-01" />}
        </Field>
        <Field id="cp-blood" label="Blood group" span={4} optional error={errors.bloodGroup}>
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
        <Field id="cp-joined" label="Date joined" span={4} optional error={errors.joinedOn}>
          {(c) => <input {...c} className="st-input" type="date" value={v.joinedOn} onChange={set('joinedOn')} max={today} />}
        </Field>
        <Field id="cp-address" label="Address" optional error={errors.address}>
          {(c) => <textarea {...c} className="st-input st-textarea" rows={3} value={v.address} onChange={set('address')} maxLength={500} autoComplete="off" />}
        </Field>
      </FormSection>

      <FormSection id="cp-h-emergency" title="Emergency contact" description="Who to call if something happens on the road.">
        <Field id="cp-ename" label="Name" span={6} optional error={errors.emergencyName} hint="And how they are related, like Lakshmi (wife).">
          {(c) => <input {...c} className="st-input" value={v.emergencyName} onChange={set('emergencyName')} maxLength={191} autoComplete="off" />}
        </Field>
        <Field id="cp-ephone" label="Mobile number" span={6} optional error={errors.emergencyPhone} hint="10 digits, like 98400 12345.">
          {(c) => (
            <input
              {...c}
              className="st-input"
              type="tel"
              inputMode="tel"
              value={v.emergencyPhone}
              onChange={set('emergencyPhone')}
              onBlur={() => {
                if (v.emergencyPhone.trim() && !normalizePhone(v.emergencyPhone)) setErrors((e) => ({ ...e, emergencyPhone: BAD_PHONE }));
              }}
              maxLength={32}
              autoComplete="off"
            />
          )}
        </Field>
      </FormSection>

      <FormSection id="cp-h-more" title={role === 'driver' ? 'Licence class and notes' : 'Notes'} description="Anything the office should know.">
        {role === 'driver' ? (
          <Field id="cp-class" label="Licence class" span={6} optional error={errors.licenceClass} hint="As printed on the licence, like TRANSPORT or HGV, HPMV.">
            {(c) => (
              <input
                {...c}
                className="st-input"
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
      </FormSection>

      <FormBar float={card ? 'never' : 'dirty'} state={barState({ pending, saved, dirty })} idle={card ? 'Fill in what you have, then save' : 'Personal details saved'}>
        {card ? (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setV(initial);
              setErrors({});
              card.close();
            }}
          >
            Cancel
          </Button>
        ) : dirty && !pending ? (
          <Button
            variant="ghost"
            onClick={() => {
              setV(initial);
              setErrors({});
            }}
          >
            Discard
          </Button>
        ) : null}
        <Button type="submit" variant="primary" icon={CheckIcon} loading={pending} disabled={!dirty}>
          {pending ? 'Saving' : 'Save personal details'}
        </Button>
      </FormBar>
    </form>
  );
}
