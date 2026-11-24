'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { BusIcon, CheckIcon, PlusIcon } from '@/components/icons';
import SeatMap from '@/components/seatmap/SeatMap';
import { AMENITY_CHOICES } from '@/lib/domain/amenities';
import { allowedPatterns, defaultRows, generateLayout } from '@/lib/domain/generateLayout';
import { describeLayout, seatSummary, type BusType, type SeatPattern } from '@/lib/domain/layout';
import { addBusPhotoAction, createBusAction, type BusActionResult, type BusErrors } from '@/lib/server/bus-actions';
import { ErrorSummary, Field, Switch } from '../Field';
import { AsideCard, FormLayout, FormSection, Tips } from '../FormLayout';
import { useFormGuard } from '../formGuard';
import type { GlyphName } from '../Glyphs';
import { ChoiceCards, GuidedBar, GuidedFrame, Rail, Step, Ticket, TicketPart, stampPause, useGuided, type Choice } from '../Guided';
import { toast } from '../Toast';
import NewBusPhotos, { type PickedPhoto } from './NewBusPhotos';
import { handOverPhotos, type FailedPhoto } from './photoHandover';

/* Add a bus (/admin/buses/new), as a short journey: the basics, then AC and the type (big cards),
   then the pattern and length with the seat map drawn large as it changes, then amenities and
   photos, then its papers to check before Create. Beside it a bus card (cover, name, type, seats)
   and, after the layout stop, the seat map, drawn from the same generator the server uses, follow
   every choice. Create makes the bus and its seats together, then sends the photos one request
   each (one photo per request keeps every request under the upload limit, however many are
   picked), and opens the bus page, where everything stays editable. A photo that fails never loses
   the bus: the bus page shows it with the reason, to try again. What was typed always stays. */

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

const TYPE_GLYPH: Record<BusType, GlyphName> = { seater: 'seat', sleeper: 'berth', seater_sleeper: 'mixed' };

const AC_CHOICES: Choice<'ac' | 'non-ac'>[] = [
  { value: 'ac', title: 'AC', text: 'Air-conditioned.', glyph: 'ac' },
  { value: 'non-ac', title: 'Non-AC', text: 'Windows and fans.', glyph: 'fan' },
];

/** Three rows of one deck from above, front at the top: how many places either side of the aisle. */
function PatternSketch({ busType, pattern }: { busType: BusType; pattern: SeatPattern }) {
  const [left, right] = pattern.split('+').map(Number);
  const berth = busType !== 'seater';
  const w = berth ? 9 : 8;
  const h = berth ? 16 : 8;
  const gap = 2;
  const aisle = 10;
  const parts: React.ReactNode[] = [];
  const width = (left + right) * w + (left + right - 2) * gap + aisle;
  const x0 = (56 - width) / 2;
  for (let r = 0; r < 3; r++) {
    const y = 8 + r * (h + 4);
    for (let i = 0; i < left; i++) parts.push(<rect key={`l${r}${i}`} x={x0 + i * (w + gap)} y={y} width={w} height={h} rx="2" />);
    const xr = x0 + left * w + (left - 1) * gap + aisle;
    for (let i = 0; i < right; i++) {
      // a sleeper's "2" side is one double berth
      if (berth && right === 2) {
        if (i === 0) parts.push(<rect key={`r${r}`} x={xr} y={y} width={w * 2 + gap} height={h} rx="2" />);
      } else parts.push(<rect key={`r${r}${i}`} x={xr + i * (w + gap)} y={y} width={w} height={h} rx="2" />);
    }
  }
  return (
    <svg className="gl bx-pat" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      <g className="gl-accent">{parts}</g>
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
  const [stamped, setStamped] = useState(false);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  /** While the photos go up after the bus is made: "Saving photo 2 of 3". */
  const [progress, setProgress] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [codeLeft, setCodeLeft] = useState(false);

  const dirty =
    code !== suggestedCode || Boolean(name || registration || makeModel) || isAc !== null || busType !== null || amenities.length > 0 || photos.length > 0;
  // Ctrl+S creates at once from any step (the bar's Create is on the last)
  useFormGuard({ dirty: dirty && !progress, root: formRef, submit: () => void save() });

  const clear = (key: keyof BusErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));

  const rowCount = Number(rows);
  const rowsOk = Number.isInteger(rowCount) && rowCount >= MIN_ROWS && rowCount <= MAX_ROWS;

  // the preview: the same generator the server uses, so what is drawn is what is created
  const layout = useMemo(() => {
    if (!busType || !rowsOk) return null;
    return generateLayout({ busType, pattern, rows: rowCount, fullBackRow });
  }, [busType, pattern, rowCount, rowsOk, fullBackRow]);

  const codeNow = code.trim().toLowerCase();
  const g = useGuided([
    {
      id: 'basics',
      label: 'Basics',
      fields: ['code', 'name', 'registration', 'makeModel'],
      need: !codeNow
        ? 'Type the bus number, like bus_105'
        : !CODE.test(codeNow)
          ? 'Use 2 to 64 letters, digits, _ or - for the bus number'
          : !name.trim()
            ? 'Give the bus a name passengers will see'
            : registration.trim().length > 20
              ? 'Keep the registration number to 20 characters'
              : null,
    },
    { id: 'type', label: 'Type', fields: ['isAc', 'busType'], need: isAc === null ? 'Choose AC or Non-AC' : !busType ? 'Choose seater, sleeper or seater + sleeper' : null },
    { id: 'layout', label: 'Layout', fields: ['pattern', 'rows'], need: !rowsOk ? `Choose ${MIN_ROWS} to ${MAX_ROWS} rows` : null },
    { id: 'extras', label: 'On board', fields: ['amenities'] },
    { id: 'check', label: 'Check' },
  ]);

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

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    g.submit(event, () => void save(), showStepProblems);
  }

  /** Continue before the step is ready: that step's problems show by their fields. */
  function showStepProblems() {
    const step = g.current;
    const problems = check();
    const mine = Object.fromEntries(Object.entries(problems).filter(([k]) => step.fields?.includes(k)));
    setErrors((e) => ({ ...e, ...mine }));
    const first = summaryFields.find((f) => mine[f.key as keyof BusErrors]);
    if (first) document.getElementById(first.id)?.focus();
  }

  async function save() {
    if (pending) return;
    const problems = check();
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      g.showProblems(problems);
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
      g.showProblems(result.errors);
      return;
    }
    const busCode = code.trim().toLowerCase();
    // the bus is made: its papers are stamped while the photos go up
    setStamped(true);
    // now each photo, in order, so the first is the cover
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
    window.setTimeout(() => router.push(`/admin/buses/${result.id}`), photos.length > 0 ? 0 : stampPause());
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
  const typeLine = busType ? `${isAc === null ? '' : isAc ? 'AC ' : 'Non-AC '}${typeTitle} ${pattern}` : null;
  const codeShown = code.trim().toLowerCase();

  const busCard = (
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
          <p className="pv-id__sub">{codeShown || 'bus number'}</p>
        </div>
        <dl className="pv-rows">
          <div>
            <dt>Type</dt>
            <dd className={busType ? undefined : 'is-blank'}>{typeLine ?? 'Not chosen yet'}</dd>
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
  );

  const aside = (
    <>
      {busCard}
      {layout && g.current.id !== 'layout' ? (
        <AsideCard title="Seat layout" meta={`${total} ${busType === 'seater' ? 'seats' : 'places'}`} className="bx-aside-map pv--wide-only">
          <SeatMap seats={layout.seats} decks={layout.decks} mode="view" />
          <p className="pv-note">The layout it starts with. Move, add or remove seats on the bus page after.</p>
        </AsideCard>
      ) : null}
      <Tips
        items={[
          'Pick the type and the seat map is drawn, from the same rules the bus is made with.',
          'Everything except the bus number and the type stays editable on the bus page.',
        ]}
      />
    </>
  );

  return (
    <FormLayout aside={aside}>
      <form ref={formRef} className="fp-form bx-form" onSubmit={onSubmit} noValidate aria-busy={pending || undefined}>
        <GuidedFrame g={g}>
          <Rail g={g} label="Adding a bus" />
          <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

          <Step g={g} id="basics">
            <FormSection id="bx-h-basics" title="Which bus is it?" description="How staff and passengers tell this bus apart.">
              <Field
                id="bx-code"
                label="Bus number"
                span={5}
                error={errors.code}
                valid={codeLeft && !errors.code && CODE.test(codeShown)}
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
          </Step>

          <Step g={g} id="type">
            <FormSection id="bx-h-type" title="What kind of bus?" description="Decides the decks and how the seats are laid out. It can’t be changed once the bus is made.">
              <ChoiceCards
                name="bx-ac"
                legend="Air conditioning"
                firstId="bx-ac-first"
                value={isAc === null ? null : isAc ? 'ac' : 'non-ac'}
                options={AC_CHOICES}
                onChange={(v) => {
                  setIsAc(v === 'ac');
                  clear('isAc');
                }}
                error={errors.isAc}
              />
              <ChoiceCards
                name="bx-type"
                legend="Seats or berths"
                firstId="bx-type-first"
                value={busType}
                options={TYPES.map((t) => ({ value: t.value, title: t.title, text: t.text, glyph: TYPE_GLYPH[t.value] }))}
                onChange={chooseType}
                error={errors.busType}
              />
            </FormSection>
          </Step>

          <Step g={g} id="layout">
            <FormSection id="bx-h-size" title="How is it laid out?" description="Seats across, either side of the aisle, and how many rows from front to back.">
              {busType ? (
                <>
                  {patterns.length > 1 ? (
                    <div id="bx-pattern-first" data-span="12">
                      <ChoiceCards
                        name="bx-pattern"
                        legend="Pattern"
                        value={pattern}
                        options={patterns.map((p) => ({ value: p, title: p, text: PATTERN_HINT[busType][p], art: <PatternSketch busType={busType} pattern={p} /> }))}
                        onChange={choosePattern}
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
                </>
              ) : (
                <p className="bx-muted">Choose the type first.</p>
              )}
            </FormSection>
            {layout ? (
              <section className="bx-stage" aria-labelledby="bx-stage-title">
                <div className="bx-stage__head">
                  <h3 className="bx-stage__title" id="bx-stage-title">
                    The seat map
                  </h3>
                  <p className="bx-stage__sum" aria-live="polite">
                    {isAc === null ? `${typeTitle} ${pattern}: ${seatSummary(layout.seats)}` : describeLayout({ isAc, busType: busType!, pattern }, layout.seats)}
                  </p>
                </div>
                <SeatMap seats={layout.seats} decks={layout.decks} mode="view" />
              </section>
            ) : null}
          </Step>

          <Step g={g} id="extras">
            <FormSection id="bx-h-amenities" title="What does it have on board?" description="Shown to passengers when they choose a bus. Pick all that apply.">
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
            <FormSection id="bx-h-photos" title="Photos" description="Optional. Saved right after the bus. The first is the cover; use the arrows to change the order.">
              <NewBusPhotos photos={photos} onChange={setPhotos} disabled={pending} />
            </FormSection>
          </Step>

          <Step g={g} id="check">
            <Ticket
              kind="Bus papers"
              title={name.trim() ? `${name.trim()}, ${codeShown}` : codeShown || 'New bus'}
              sub="Everything except the number and the type stays editable on the bus page."
              stamped={stamped}
              stamp="Added"
            >
              <TicketPart
                g={g}
                step="basics"
                title="The bus"
                rows={[
                  { label: 'Bus number', value: codeShown || 'Not given', blank: !codeShown },
                  { label: 'Name', value: name.trim() || 'Not given', blank: !name.trim() },
                  { label: 'Registration', value: registration.trim().toUpperCase() || 'Not given', blank: !registration.trim() },
                  { label: 'Make and model', value: makeModel.trim() || 'Not given', blank: !makeModel.trim() },
                ]}
              />
              <TicketPart
                g={g}
                step="type"
                title="Type"
                rows={[
                  { label: 'Air conditioning', value: isAc === null ? 'Not chosen' : isAc ? 'AC' : 'Non-AC', blank: isAc === null },
                  { label: 'Seats or berths', value: typeTitle ?? 'Not chosen', blank: !typeTitle },
                ]}
              />
              <TicketPart
                g={g}
                step="layout"
                title="Seats"
                rows={[
                  { label: 'Pattern', value: busType ? pattern : 'Not set', blank: !busType },
                  { label: 'Rows', value: rowsOk ? String(rowCount) : 'Not set', blank: !rowsOk },
                  { label: 'Seats', value: layout ? seatSummary(layout.seats) : 'Not set', blank: !layout, wide: true },
                ]}
              />
              <TicketPart
                g={g}
                step="extras"
                title="On board"
                rows={[
                  { label: 'Amenities', value: amenities.length ? amenities.join(', ') : 'None picked', blank: !amenities.length, wide: true },
                  { label: 'Photos', value: photos.length ? `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}, the first is the cover` : 'None yet', blank: !photos.length, wide: true },
                ]}
              >
                {coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a local preview of a picked file
                  <img className="bx-ticket-cover" src={coverUrl} alt="" />
                ) : null}
              </TicketPart>
            </Ticket>
          </Step>

          <GuidedBar
            g={g}
            pending={pending}
            pendingLabel={progress ?? 'Creating…'}
            createLabel="Create bus"
            createIcon={PlusIcon}
            cancelHref="/admin/buses"
            ready="Check the papers, then create the bus"
            extra={
              <p className="sr-only" role="status">
                {progress ?? ''}
              </p>
            }
          />
        </GuidedFrame>
      </form>
    </FormLayout>
  );
}
