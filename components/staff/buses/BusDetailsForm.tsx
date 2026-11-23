'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { CheckIcon } from '@/components/icons';
import { AMENITY_CHOICES } from '@/lib/domain/amenities';
import { updateBusAction, type BusActionResult, type BusErrors } from '@/lib/server/bus-actions';
import Button from '../Button';
import { ErrorSummary, Field, Switch } from '../Field';
import { toast } from '../Toast';
import { useFormGuard, useSavedFlash } from '../formGuard';

/* The bus's details on its page: name, registration, make and model, AC, amenities and whether it
   is in service. The number, type and pattern are fixed once the bus exists (the layout is edited
   beside this). A failed save keeps everything typed and says what to fix. */

const OFFLINE = 'Not saved. Check the connection and try again.';

export type BusDetails = {
  id: number;
  name: string;
  registration: string | null;
  makeModel: string | null;
  isAc: boolean;
  amenities: string[];
  isActive: boolean;
};

export default function BusDetailsForm({ bus }: { bus: BusDetails }) {
  const router = useRouter();
  const [name, setName] = useState(bus.name);
  const [registration, setRegistration] = useState(bus.registration ?? '');
  const [makeModel, setMakeModel] = useState(bus.makeModel ?? '');
  const [isAc, setIsAc] = useState(bus.isAc);
  const [amenities, setAmenities] = useState<string[]>(bus.amenities);
  const [isActive, setIsActive] = useState(bus.isActive);
  const [errors, setErrors] = useState<BusErrors>({});
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, markSaved] = useSavedFlash(`bus-details-${bus.id}`);
  // what the form is compared with: the bus as loaded, then what was last saved
  const [base, setBase] = useState(() => ({
    name: bus.name,
    registration: bus.registration ?? '',
    makeModel: bus.makeModel ?? '',
    isAc: bus.isAc,
    isActive: bus.isActive,
    amenities: bus.amenities,
  }));
  const dirty =
    name !== base.name ||
    registration !== base.registration ||
    makeModel !== base.makeModel ||
    isAc !== base.isAc ||
    isActive !== base.isActive ||
    [...amenities].sort().join('|') !== [...base.amenities].sort().join('|');
  useFormGuard({ dirty, root: formRef });

  const clear = (key: keyof BusErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));
  // the usual amenities, plus any other short name this bus already has
  const choices = [...AMENITY_CHOICES, ...bus.amenities.filter((a) => !(AMENITY_CHOICES as readonly string[]).includes(a))];

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!name.trim()) {
      setErrors({ name: 'Give the bus a name passengers will see, like Kaveri Express' });
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setPending(true);
    setErrors({});
    let result: BusActionResult | undefined;
    try {
      result = await updateBusAction(bus.id, { name, registration, makeModel, isAc, amenities, isActive });
    } catch {
      result = { ok: false, errors: { form: OFFLINE } };
    }
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setBase({ name, registration, makeModel, isAc, isActive, amenities });
    markSaved();
    toast('Details saved');
    router.refresh();
  }

  return (
    <section className="st-panel" aria-labelledby="bp-h-details" id="bp-details">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="bp-h-details">
          Details
        </h2>
      </div>
      <form ref={formRef} className="st-panel__body bp-form" onSubmit={save} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
        <ErrorSummary
          ref={summaryRef}
          errors={errors}
          fields={[
            { key: 'name', id: 'bp-name', label: 'Name' },
            { key: 'registration', id: 'bp-reg', label: 'Registration' },
            { key: 'makeModel', id: 'bp-make', label: 'Make and model' },
            { key: 'isAc', id: 'bp-ac-first', label: 'AC' },
            { key: 'isActive', id: 'bp-active', label: 'In service' },
          ]}
        />
        <Field id="bp-name" label="Name" error={errors.name} hint="What passengers see when they book.">
          {(c) => (
            <input
              {...c}
              className="st-input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                clear('name');
              }}
              autoComplete="off"
              maxLength={191}
            />
          )}
        </Field>
        <div className="bp-pair">
          <Field id="bp-reg" label="Registration" optional error={errors.registration} hint="Like TN 01 AB 1234">
            {(c) => (
              <input
                {...c}
                className="st-input"
                value={registration}
                onChange={(e) => {
                  setRegistration(e.target.value);
                  clear('registration');
                }}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={20}
              />
            )}
          </Field>
          <Field id="bp-make" label="Make and model" optional error={errors.makeModel} hint="Like Volvo 9600">
            {(c) => (
              <input
                {...c}
                className="st-input"
                value={makeModel}
                onChange={(e) => {
                  setMakeModel(e.target.value);
                  clear('makeModel');
                }}
                autoComplete="off"
                maxLength={80}
              />
            )}
          </Field>
        </div>

        <fieldset className="st-field bp-fieldset" data-invalid={errors.isAc ? true : undefined}>
          <legend className="st-field__label">Air conditioning</legend>
          <div className="st-seg">
            {[
              { v: true, label: 'AC' },
              { v: false, label: 'Non-AC' },
            ].map((o, i) => (
              <label className="st-seg__opt" key={o.label}>
                <input
                  id={i === 0 ? 'bp-ac-first' : undefined}
                  className="st-seg__input"
                  type="radio"
                  name="bp-ac"
                  value={o.v ? 'ac' : 'non-ac'}
                  checked={isAc === o.v}
                  onChange={() => {
                    setIsAc(o.v);
                    clear('isAc');
                  }}
                />
                <span className="st-seg__label">{o.label}</span>
              </label>
            ))}
          </div>
          {errors.isAc ? <p className="st-field__error">{errors.isAc}</p> : null}
        </fieldset>

        <fieldset className="st-field bp-fieldset">
          <legend className="st-field__label">Amenities</legend>
          <div className="bx-chips">
            {choices.map((a) => {
              const on = amenities.includes(a);
              return (
                <label className="bx-chip" key={a}>
                  <input
                    className="bx-chip__input"
                    type="checkbox"
                    value={a}
                    checked={on}
                    onChange={() => setAmenities((list) => (on ? list.filter((x) => x !== a) : [...list, a]))}
                  />
                  <span className="bx-chip__label">
                    <CheckIcon />
                    {a}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <Switch
          id="bp-active"
          label="In service"
          checked={isActive}
          onChange={(on) => {
            setIsActive(on);
            clear('isActive');
          }}
          hint={isActive ? 'Passengers can book it on its trips.' : 'Kept here, but not offered to passengers.'}
        />

        <div className="bp-form__actions" data-dirty={dirty || undefined}>
          <p className="bp-form__state" role="status">
            {pending ? '' : dirty ? 'Unsaved changes' : saved ? 'Saved' : ''}
          </p>
          {dirty && !pending ? (
            <Button
              variant="ghost"
              onClick={() => {
                setName(base.name);
                setRegistration(base.registration);
                setMakeModel(base.makeModel);
                setIsAc(base.isAc);
                setAmenities(base.amenities);
                setIsActive(base.isActive);
                setErrors({});
              }}
            >
              Discard
            </Button>
          ) : null}
          <Button type="submit" variant={dirty ? 'primary' : 'secondary'} icon={saved && !dirty ? CheckIcon : undefined} loading={pending} disabled={!dirty}>
            {pending ? 'Saving' : 'Save details'}
          </Button>
        </div>
      </form>
    </section>
  );
}
