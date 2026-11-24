'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { AlertIcon, CheckIcon } from '@/components/icons';
import { AMENITY_CHOICES } from '@/lib/domain/amenities';
import { busTripsAheadNote } from '@/lib/format';
import { updateBusAction, type BusActionResult, type BusErrors } from '@/lib/server/bus-actions';
import Button from '../Button';
import { ErrorSummary, Field, Switch } from '../Field';
import { toast } from '../Toast';
import { useFormGuard, useSavedFlash } from '../formGuard';
import { useEditCard } from '../EditCard';
import FormBar, { barState } from '../FormBar';

/* The bus's details on its page, inside its Bus details card: name, registration, make and model,
   AC, amenities and whether it is in service. The number, type and pattern are fixed once the bus
   exists (the layout has its own tab). A failed save keeps everything typed and says what to fix;
   a good one closes the card. */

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

/** `tripsAhead`: its scheduled trips still to come, said before it is switched off. */
export default function BusDetailsForm({ bus, tripsAhead = 0 }: { bus: BusDetails; tripsAhead?: number }) {
  const router = useRouter();
  const card = useEditCard();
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
    // in its card: the card refreshes the page and closes once the saved values have landed
    if (card) card.close(true);
    else router.refresh();
  }

  function reset() {
    setName(base.name);
    setRegistration(base.registration);
    setMakeModel(base.makeModel);
    setIsAc(base.isAc);
    setAmenities(base.amenities);
    setIsActive(base.isActive);
    setErrors({});
  }

  return (
      <form ref={formRef} className="fp-form ic-form bp-form" onSubmit={save} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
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
        <div className="fp-grid">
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
          <Field id="bp-reg" label="Registration" span={6} optional error={errors.registration} hint="Like TN 01 AB 1234">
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
          <Field id="bp-make" label="Make and model" span={6} optional error={errors.makeModel} hint="Like Volvo 9600">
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

        <fieldset className="st-field bp-fieldset" data-span="6" data-invalid={errors.isAc ? true : undefined}>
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
        {/* switching it off with trips still to come: say what happens to them before Save */}
        {base.isActive && !isActive && busTripsAheadNote(tripsAhead) ? (
          <p className="st-callout st-callout--warning bx-off-note" role="status">
            <AlertIcon />
            <span>{busTripsAheadNote(tripsAhead)}</span>
          </p>
        ) : null}

        </div>
        <FormBar float="never" state={barState({ pending, saved, dirty })} idle="Change what you need, then save">
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              reset();
              card?.close();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={CheckIcon} loading={pending} disabled={!dirty}>
            {pending ? 'Saving' : 'Save details'}
          </Button>
        </FormBar>
      </form>
  );
}
