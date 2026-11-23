'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { BusIcon, CheckIcon, PlusIcon } from '@/components/icons';
import SeatMap from '@/components/seatmap/SeatMap';
import { AMENITY_CHOICES } from '@/lib/domain/amenities';
import { allowedPatterns, defaultRows, generateLayout } from '@/lib/domain/generateLayout';
import { describeLayout, seatSummary, type BusType, type SeatPattern } from '@/lib/domain/layout';
import { addBusPhotoAction, createBusAction, type BusActionResult, type BusErrors } from '@/lib/server/bus-actions';
import Button from '../Button';
import { ErrorSummary, Field, Segmented, Switch } from '../Field';
import FormBar from '../FormBar';
import { AsideCard, FormLayout, FormSection, Tips } from '../FormLayout';
import { useFormGuard } from '../formGuard';
import { toast } from '../Toast';
import NewBusPhotos, { type PickedPhoto } from './NewBusPhotos';
import { handOverPhotos, type FailedPhoto } from './photoHandover';

/* Add a bus (/admin/buses/new): one page of short sections. The basics, then AC and the type; once
   a type is chosen the rest appears: pattern and length, and amenities, then photos. Beside the form
   a bus card (cover, name, type, seats) and the live seat map, drawn from the same generator the
   server uses, follow every choice. Create makes the bus and its
   seats together, then sends the photos one request each (one photo per request keeps every request
   under the upload limit, however many are picked), and opens the bus page, where everything stays
   editable. A photo that fails never loses the bus: the bus page shows it with the reason, to try
   again. What was typed always stays. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const CODE = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const MIN_ROWS = 2;
const MAX_ROWS = 20;

const TYPES: { value: BusType; title: string; text: string }[] = [
  { value: 'seater', title: 'Seater', text: 'Seats only, on one deck.' },
  { value: 'sleeper', title: 'Sleeper', text: 'Berths on a lower and an upper deck.' },
  { value: 'seater_sleeper', title: 'Seater + Sleeper', text: 'Berths and seats below, berths above.' },
];

const PATTERN_HINT: Record<BusType, Partial<Record<SeatPattern, string>>> = {
  seater: {
    '2+2': 'Two seats on each side of the aisle.',
    '2+1': 'One seat on the left of the aisle, two on the right.',
  },
  sleeper: {
    '2+1': 'A single berth on the left of the aisle, a double berth on the right. Both decks.',
    '1+1': 'A single berth on each side of the aisle. Both decks.',
  },
  seater_sleeper: {
    '2+1': 'Lower deck: single berths on the left, two seats per row on the right. Upper deck: single berths on the left, double berths on the right.',
  },
};

/** Run a Server Action; a dropped connection comes back as a readable error, never a crash. */
async function callAction(run: () => Promise<BusActionResult>): Promise<BusActionResult | null> {
  try {
    // undefined when the action redirected (signed out meanwhile): the router is already moving
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

/** Save one photo of a just-made bus; a dropped connection comes back as a reason, never a crash. */
async function sendPhoto(busId: number, file: File): Promise<string | null> {
  const form = new FormData();
  form.set('busId', String(busId));
  form.set('photo', file);
  try {
    const result = await addBusPhotoAction(form);
    if (!result) return 'Not saved. Check the connection and try again.';
    return result.ok ? null : result.error;
  } catch {
    return 'Not saved. Check the connection and try again.';
  }
}

/** A tiny top view of one deck of each type, front at the top. */
function TypeSketch({ type }: { type: BusType }) {
  const seat = (x: number, y: number) => <rect key={`s${x}-${y}`} x={x} y={y} width="6" height="6" rx="1.5" />;
  const berth = (x: number, y: number) => <rect key={`b${x}-${y}`} x={x} y={y} width="6" height="14" rx="2" />;
  const parts: React.ReactNode[] = [];
  if (type === 'seater') {
    for (let r = 0; r < 5; r++) for (const x of [6, 13, 27, 34]) parts.push(seat(x, 12 + r * 8));
  } else if (type === 'sleeper') {
    for (let r = 0; r < 3; r++) for (const x of [6, 27, 33]) parts.push(berth(x, 12 + r * 16));
  } else {
    for (let r = 0; r < 3; r++) parts.push(berth(6, 12 + r * 16));
    for (let r = 0; r < 6; r++) for (const x of [27, 34]) parts.push(seat(x, 12 + r * 8));
  }
  return (
    <svg className="bx-sketch" viewBox="0 0 46 64" aria-hidden="true" focusable="false">
      <path className="bx-sketch__body" d="M2 12a10 10 0 0 1 10-10h22a10 10 0 0 1 10 10v46a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" />
      <g className="bx-sketch__seats">{parts}</g>
    </svg>
  );
}

export default function NewBusForm({ suggestedCode }: { suggestedCode: string }) {
  const router = useRouter();
  const [code, setCode] = useState(suggestedCode);
  const [name, setName] = useState('');
  const [registration, setRegistration] = useState('');
  const [makeModel, setMakeModel] = useState('');
  const [isAc, setIsAc] = useState<boolean | null>(null);
  const [busType, setBusType] = useState<BusType | null>(null);
  const [pattern, setPattern] = useState<SeatPattern>('2+2');
  const [rows, setRows] = useState('10');
  const [rowsTouched, setRowsTouched] = useState(false);
  const [fullBackRow, setFullBackRow] = useState(true);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [errors, setErrors] = useState<BusErrors>({});
  const [pending, setPending] = useState(false);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  /** While the photos go up after the bus is made: "Saving photo 2 of 3". */
  const [progress, setProgress] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [codeLeft, setCodeLeft] = useState(false);

  const dirty =
    code !== suggestedCode || Boolean(name || registration || makeModel) || isAc !== null || busType !== null || amenities.length > 0 || photos.length > 0;
  useFormGuard({ dirty: dirty && !progress, root: formRef });

  const clear = (key: keyof BusErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));

  const rowCount = Number(rows);
  const rowsOk = Number.isInteger(rowCount) && rowCount >= MIN_ROWS && rowCount <= MAX_ROWS;

  // the preview: the same generator the server uses, so what is drawn is what is created
  const layout = useMemo(() => {
    if (!busType || !rowsOk) return null;
    return generateLayout({ busType, pattern, rows: rowCount, fullBackRow });
  }, [busType, pattern, rowCount, rowsOk, fullBackRow]);

  function chooseType(t: BusType) {
    setBusType(t);
    clear('busType');
    const p = allowedPatterns(t)[0];
    setPattern(p);
    if (!rowsTouched || busType === null) setRows(String(defaultRows(t, p)));
  }

  function choosePattern(p: SeatPattern) {
    setPattern(p);
    clear('pattern');
    if (busType && !rowsTouched) setRows(String(defaultRows(busType, p)));
  }

  function changeRows(value: string) {
    setRows(value.replace(/[^\d]/g, '').slice(0, 2));
    setRowsTouched(true);
    clear('rows');
  }

  function step(by: number) {
    const n = Number.isInteger(rowCount) ? rowCount : MIN_ROWS;
    changeRows(String(Math.min(MAX_ROWS, Math.max(MIN_ROWS, n + by))));
  }

  /** The checks the server makes too, so most problems show before anything is sent. */
  function check(): BusErrors {
    const e: BusErrors = {};
    const c = code.trim().toLowerCase();
    if (!c) e.code = 'Type the bus number, like bus_105';
    else if (!CODE.test(c)) e.code = 'Use 2 to 64 letters, digits, _ or -, with no spaces, like bus_105';
    if (!name.trim()) e.name = 'Give the bus a name passengers will see, like Kaveri Express';
    if (registration.trim().length > 20) e.registration = 'Keep the registration number to 20 characters, like TN 01 AB 1234';
    if (isAc === null) e.isAc = 'Choose AC or Non-AC';
    if (!busType) e.busType = 'Choose seater, sleeper or seater + sleeper';
    else if (!rowsOk) e.rows = `Choose ${MIN_ROWS} to ${MAX_ROWS} rows`;
    return e;
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const problems = check();
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setPending(true);
    setErrors({});
    const result = await callAction(() =>
      createBusAction({ code, name, registration, makeModel, isAc, busType, pattern, rows: rowCount, fullBackRow, amenities }),
    );
    if (!result) return;
    if (!result.ok) {
      setPending(false);
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    const busCode = code.trim().toLowerCase();
    // the bus is made: now each photo, in order, so the first is the cover
    const failed: FailedPhoto[] = [];
    for (const [i, p] of photos.entries()) {
      setProgress(`Saving photo ${i + 1} of ${photos.length}`);
      const problem = await sendPhoto(result.id, p.file);
      if (problem) failed.push({ file: p.file, message: problem });
    }
    handOverPhotos(result.id, failed);
    toast(
      failed.length === 0
        ? `${busCode} added`
        : `${busCode} added. ${failed.length === 1 ? '1 photo was' : `${failed.length} photos were`} not saved; see Photos.`,
    );
    // stays busy while the bus page opens
    setProgress('Opening the bus');
    router.push(`/admin/buses/${result.id}`);
  }

  const patterns = busType ? allowedPatterns(busType) : [];
  const summaryFields = [
    { key: 'code', id: 'bx-code', label: 'Bus number' },
    { key: 'name', id: 'bx-name', label: 'Name' },
    { key: 'registration', id: 'bx-reg', label: 'Registration' },
    { key: 'makeModel', id: 'bx-make', label: 'Make and model' },
    { key: 'isAc', id: 'bx-ac-first', label: 'AC' },
    { key: 'busType', id: 'bx-type-first', label: 'Type' },
    { key: 'pattern', id: 'bx-pattern-first', label: 'Pattern' },
    { key: 'rows', id: 'bx-rows', label: 'Rows' },
    { key: 'amenities', id: 'bx-amenities', label: 'Amenities' },
  ];
  const seatWord = busType === 'seater' ? 'seat rows' : 'berth rows';
  const total = layout?.seats.length ?? 0;

  const coverUrl = photos[0]?.url ?? null;
  const typeTitle = busType ? TYPES.find((t) => t.value === busType)!.title : null;
  const aside = (
    <>
      <AsideCard title="Bus card" meta="Follows what you choose">
        <div className="bx-card">
          <div className="bx-card__cover">
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local preview of a picked file
              <img src={coverUrl} alt="" />
            ) : (
              <span className="bx-card__nocover">
                <BusIcon />
                <span>{photos.length === 0 ? 'The first photo is the cover' : ''}</span>
              </span>
            )}
          </div>
          <div className="bx-card__text">
            <p className={`pv-id__name${name.trim() ? '' : ' is-blank'}`}>{name.trim() || 'Bus name'}</p>
            <p className="pv-id__sub">{code.trim().toLowerCase() || 'bus number'}</p>
          </div>
          <dl className="pv-rows">
            <div>
              <dt>Type</dt>
              <dd className={busType ? undefined : 'is-blank'}>
                {busType ? `${isAc === null ? '' : isAc ? 'AC ' : 'Non-AC '}${typeTitle} ${pattern}` : 'Not chosen yet'}
              </dd>
            </div>
            <div>
              <dt>Seats</dt>
              <dd className={layout ? 'bx-summary' : 'is-blank'} aria-live="polite">
                {layout ? seatSummary(layout.seats) : 'Choose a type'}
              </dd>
            </div>
            <div>
              <dt>Amenities</dt>
              <dd className={amenities.length ? undefined : 'is-blank'}>{amenities.length ? amenities.join(', ') : 'None picked'}</dd>
            </div>
          </dl>
        </div>
      </AsideCard>
      {layout ? (
        <AsideCard title="Seat layout" meta={`${total} ${busType === 'seater' ? 'seats' : 'places'}`} className="bx-aside-map">
          <SeatMap seats={layout.seats} decks={layout.decks} mode="view" />
          <p className="pv-note">The layout it starts with. Move, add or remove seats on the bus page after.</p>
        </AsideCard>
      ) : (
        <Tips
          items={[
            'Pick the type and the seat map is drawn here, from the same rules the bus is made with.',
            'Everything except the bus number and the type stays editable on the bus page.',
          ]}
        />
      )}
    </>
  );

  return (
    <FormLayout aside={aside}>
      <form ref={formRef} className="fp-form bx-form" onSubmit={save} noValidate aria-busy={pending || undefined}>
        <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

        <FormSection id="bx-h-basics" title="Basics" description="How staff and passengers tell this bus apart.">
          <Field
            id="bx-code"
            label="Bus number"
            span={5}
            error={errors.code}
            valid={codeLeft && !errors.code && CODE.test(code.trim().toLowerCase())}
            hint="Short and unique, like bus_105. On tickets and reports."
          >
            {(c) => (
              <input
                {...c}
                className="st-input"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  clear('code');
                }}
                onBlur={() => {
                  setCodeLeft(true);
                  const c2 = code.trim().toLowerCase();
                  if (c2 && !CODE.test(c2)) setErrors((e) => ({ ...e, code: 'Use 2 to 64 letters, digits, _ or -, with no spaces, like bus_105' }));
                }}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={64}
              />
            )}
          </Field>
          <Field id="bx-name" label="Name" span={7} error={errors.name} hint="What passengers see when they book, like Kaveri Express.">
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
          <Field id="bx-reg" label="Registration number" span={6} optional error={errors.registration} hint="Like TN 01 AB 1234">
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
          <Field id="bx-make" label="Make and model" span={6} optional error={errors.makeModel} hint="Like Volvo 9600">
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
        </FormSection>

        <FormSection id="bx-h-type" title="Type" description="Decides the decks and how the seats are laid out.">
          <fieldset
            className="st-field bx-ac"
            data-span="6"
            data-invalid={errors.isAc ? true : undefined}
            aria-describedby={errors.isAc ? 'bx-ac-error' : undefined}
          >
            <legend className="st-field__label">Air conditioning</legend>
            <div className="st-seg">
              {[
                { v: true, label: 'AC' },
                { v: false, label: 'Non-AC' },
              ].map((o, i) => (
                <label className="st-seg__opt" key={o.label}>
                  <input
                    id={i === 0 ? 'bx-ac-first' : undefined}
                    className="st-seg__input"
                    type="radio"
                    name="bx-ac"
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
            {errors.isAc ? (
              <p className="st-field__error" id="bx-ac-error">
                {errors.isAc}
              </p>
            ) : null}
          </fieldset>

          <fieldset
            className="st-field bx-types-field"
            data-invalid={errors.busType ? true : undefined}
            aria-describedby={errors.busType ? 'bx-type-error' : undefined}
          >
            <legend className="st-field__label">Seats or berths</legend>
            <div className="bx-types">
              {TYPES.map((t, i) => (
                <label className="bx-type" key={t.value}>
                  <input
                    id={i === 0 ? 'bx-type-first' : undefined}
                    className="bx-type__input"
                    type="radio"
                    name="bx-type"
                    value={t.value}
                    checked={busType === t.value}
                    onChange={() => chooseType(t.value)}
                  />
                  <span className="bx-type__card">
                    <TypeSketch type={t.value} />
                    <span className="bx-type__text">
                      <span className="bx-type__title">{t.title}</span>
                      <span className="bx-type__desc">{t.text}</span>
                    </span>
                    <span className="bx-type__tick" aria-hidden="true">
                      <CheckIcon />
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {errors.busType ? (
              <p className="st-field__error" id="bx-type-error">
                {errors.busType}
              </p>
            ) : null}
          </fieldset>
          {busType ? null : <p className="st-field__hint">Choose a type to set its pattern and length and see the seat map.</p>}
        </FormSection>

        {busType ? (
          <>
            <FormSection
              id="bx-h-size"
              title="Pattern and length"
              description="Seats across, either side of the aisle, and how many rows from front to back."
              reveal
            >
              {patterns.length > 1 ? (
                <div id="bx-pattern-first" data-span="6">
                  <Segmented
                    name="bx-pattern"
                    legend="Pattern"
                    value={pattern}
                    options={patterns.map((p) => ({ value: p, label: p }))}
                    onChange={choosePattern}
                    hint={PATTERN_HINT[busType][pattern]}
                  />
                </div>
              ) : (
                <div className="st-field" id="bx-pattern-first" data-span="6">
                  <p className="st-field__label">Pattern</p>
                  <p className="bx-fixed">{pattern}</p>
                  <p className="st-field__hint">{PATTERN_HINT[busType][pattern]}</p>
                </div>
              )}
              <Field
                id="bx-rows"
                label={busType === 'seater' ? 'Seat rows' : 'Berth rows on each deck'}
                span={6}
                error={errors.rows}
                hint={
                  rowsOk
                    ? `${MIN_ROWS} to ${MAX_ROWS}. ${rowCount} ${seatWord} make ${total} ${busType === 'seater' ? 'seats' : 'places'}.`
                    : `${MIN_ROWS} to ${MAX_ROWS} ${seatWord}.`
                }
              >
                {(c) => (
                  <div className="bx-stepper">
                    <button
                      type="button"
                      className="bx-stepper__btn"
                      onClick={() => step(-1)}
                      disabled={rowsOk && rowCount <= MIN_ROWS}
                      aria-label="One row fewer"
                    >
                      <span aria-hidden="true">−</span>
                    </button>
                    <input
                      {...c}
                      className="st-input bx-stepper__input"
                      inputMode="numeric"
                      value={rows}
                      onChange={(e) => changeRows(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                          e.preventDefault();
                          step(e.key === 'ArrowUp' ? 1 : -1);
                        }
                      }}
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className="bx-stepper__btn"
                      onClick={() => step(1)}
                      disabled={rowsOk && rowCount >= MAX_ROWS}
                      aria-label="One row more"
                    >
                      <span aria-hidden="true">+</span>
                    </button>
                  </div>
                )}
              </Field>
              {busType === 'seater' && pattern === '2+2' ? (
                <Switch
                  id="bx-backrow"
                  label="Full back row"
                  checked={fullBackRow}
                  onChange={setFullBackRow}
                  hint="Five seats across the back, filling the aisle."
                />
              ) : null}
              {layout ? (
                <p className="bx-summary bx-summary--inline" aria-hidden="true">
                  {isAc === null ? `${typeTitle} ${pattern}: ${seatSummary(layout.seats)}` : describeLayout({ isAc, busType, pattern }, layout.seats)}
                </p>
              ) : (
                <p className="bx-muted">
                  Choose {MIN_ROWS} to {MAX_ROWS} rows to see the layout.
                </p>
              )}
            </FormSection>

            <FormSection
              id="bx-h-amenities"
              title="Amenities"
              description="Shown to passengers when they choose a bus. Pick all that apply."
              reveal
            >
              <fieldset className="st-field" id="bx-amenities">
                <legend className="sr-only">Amenities</legend>
                <div className="bx-chips">
                  {AMENITY_CHOICES.map((a) => {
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
                {errors.amenities ? <p className="st-field__error">{errors.amenities}</p> : null}
              </fieldset>
            </FormSection>
          </>
        ) : null}

        <FormSection
          id="bx-h-photos"
          title="Photos"
          description="Optional. Saved right after the bus. The first is the cover; use the arrows to change the order."
        >
          <NewBusPhotos photos={photos} onChange={setPhotos} disabled={pending} />
        </FormSection>

        <FormBar state={pending ? 'saving' : dirty ? 'dirty' : 'idle'} idle="Everything stays editable on the bus page">
          <p className="sr-only" role="status">
            {progress ?? ''}
          </p>
          <Button href="/admin/buses" variant="ghost">
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={PlusIcon} loading={pending}>
            {pending ? (progress ?? 'Creating') : 'Create bus'}
          </Button>
        </FormBar>
      </form>
    </FormLayout>
  );
}
