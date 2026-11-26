'use client';

import { useRouter } from 'next/navigation';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { AlertIcon } from '@/components/auth/icons';
import { BAD_EMAIL, BAD_PHONE, isEmail, normalizePhone } from '@/lib/domain/contact';
import { routingLine, type RoutingPreview } from '@/lib/domain/customer-stage';
import { checkPassenger, GENDERS, MAX_NAME, quoteWords, type PassengerErrors } from '@/lib/domain/enquiry';
import { inr } from '@/lib/domain/seat-pick';
import { sendEnquiryAction } from '@/lib/server/enquiry-actions';
import { ChatIcon, InfoIcon, PhoneIcon } from './icons';
import ReturnLink from './ReturnLink';
import { ENQUIRY_FORM_ID, ENQUIRY_GATE_ID, ENQUIRY_LOGIN_ID, TripChoiceContext } from './TripFlow';
import { tripHref } from './trip-types';

/** Who is looking: a customer (with their account details to start from), staff, or nobody. */
export type EnquiryWho =
  | { kind: 'customer'; id: number; name: string; phone: string; email: string }
  | { kind: 'staff' }
  | null;

type Row = { name: string; age: string; gender: string };
/** Passenger details by seat label, so taking a seat off never moves someone onto another seat. */
type Draft = { rows: Record<string, Row>; phone: string; email: string };
type Errors = Record<string, string>;

/* What was typed, kept while the customer steps back to the map and returns (the step unmounts),
   per account and trip ("12:5"), so a shared phone never shows one account's details to another.
   Gone on a reload, which is fine: the seats themselves are in the address. */
const drafts = new Map<string, Draft>();
const EMPTY: Row = { name: '', age: '', gender: '' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fieldId = (key: string) => `bk-enq-${key.replace(/\./g, '-')}`;

/** Step 3: who travels and how to reach them, sent as an enquiry. Signed out, a way to log in and come back. */
export default function EnquiryForm({ who, routing = null }: { who: EnquiryWho; routing?: RoutingPreview | null }) {
  const choice = useContext(TripChoiceContext);
  if (!choice) return null;
  const back = tripHref({ tripId: choice.part.tripId, fromSeq: choice.part.from, toSeq: choice.part.to }, choice.seats.map((s) => s.label), 'details');

  if (who === null) {
    return (
      <div className="bk-enq-gate">
        <p className="bk-enq-gate__title">Log in to send your enquiry</p>
        <p className="bk-enq-gate__text">
          We need an account so you can follow your enquiry in Enquiries. Your {plural(choice.seats.length, 'seat')} stay picked: you come straight back here.
        </p>
        <div className="bk-enq-gate__acts">
          <ReturnLink to="/login" fallback={back} className="bk-btn" id={ENQUIRY_LOGIN_ID}>
            Log in to send enquiry
          </ReturnLink>
          <ReturnLink to="/signup" fallback={back} className="bk-btn bk-btn--line">
            Create an account
          </ReturnLink>
        </div>
      </div>
    );
  }
  if (who.kind === 'staff') {
    return (
      <div className="bk-enq-gate" id={ENQUIRY_GATE_ID} tabIndex={-1}>
        <p className="bk-enq-gate__title">Enquiries come from customer accounts</p>
        <p className="bk-enq-gate__text">You are signed in with a staff or agent account. To try this page as a customer, sign out and log in with a customer account.</p>
      </div>
    );
  }
  return <DetailsForm who={who} routing={routing} />;
}

function DetailsForm({ who, routing }: { who: Extract<EnquiryWho, { kind: 'customer' }>; routing: RoutingPreview | null }) {
  const choice = useContext(TripChoiceContext)!;
  const router = useRouter();
  const seats = choice.seats;
  const tripId = choice.part.tripId;
  const draftKey = `${who.id}:${tripId}`;
  const uid = useId();

  const [draft, setDraft] = useState<Draft>(() => drafts.get(draftKey) ?? { rows: {}, phone: who.phone, email: who.email });
  const [errors, setErrors] = useState<Errors>({});
  const [summary, setSummary] = useState<{ text: string; existingId?: number; myTrips?: boolean; seats?: boolean; fields?: true } | null>(null);
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  /** Which send was pressed: the usual routing, or straight to the ticket team with its chat. */
  const route = useRef<'agents' | 'team'>('agents');
  const [sendingTo, setSendingTo] = useState<'agents' | 'team'>('agents');

  // one passenger per seat, in seat order, each kept with its seat; before anything is typed, the
  // first seat starts with the account's name
  const fresh = Object.keys(draft.rows).length === 0;
  const rows: Row[] = seats.map((s, i) => draft.rows[s.label] ?? (fresh && i === 0 ? { ...EMPTY, name: who.name } : EMPTY));

  useEffect(() => {
    drafts.set(draftKey, draft);
  }, [draft, draftKey]);

  useEffect(() => {
    if (summary) summaryRef.current?.focus();
  }, [summary]);

  const setRow = (i: number, patch: Partial<Row>) =>
    setDraft((d) => {
      // the rows on screen (with the account's name, if it was still only a default) become the draft
      const shown = Object.fromEntries(seats.map((s, j) => [s.label, rows[j]]));
      const label = seats[i].label;
      return { ...d, rows: { ...shown, ...d.rows, [label]: { ...(d.rows[label] ?? rows[i]), ...patch } } };
    });

  const clear = (key: string) =>
    setErrors((e) => {
      if (!(key in e)) return e;
      const { [key]: _gone, ...rest } = e;
      return rest;
    });

  /** The errors of one passenger row, as field keys. */
  const rowErrors = (i: number, row: Row): Errors => {
    const r = checkPassenger(row);
    if (r.ok) return {};
    return Object.fromEntries(Object.entries(r.errors as PassengerErrors).map(([k, v]) => [`passenger.${i}.${k}`, v as string]));
  };

  const checkField = (key: string) => {
    let msg: string | undefined;
    const m = /^passenger\.(\d+)\.(name|age|gender)$/.exec(key);
    if (m) {
      const i = Number(m[1]);
      msg = rowErrors(i, rows[i])[key];
    } else if (key === 'phone') {
      msg = normalizePhone(draft.phone) ? undefined : BAD_PHONE;
    } else if (key === 'email') {
      const e = draft.email.trim();
      msg = e && !isEmail(e) ? BAD_EMAIL : undefined;
    }
    setErrors((prev) => {
      const { [key]: _old, ...rest } = prev;
      return msg ? { ...rest, [key]: msg } : rest;
    });
  };

  /** Blur checks a field only once something was typed in it, or it already shows a problem. */
  const onBlur = (key: string, value: string) => {
    if (value.trim() || key in errors) checkField(key);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy.current) return;
    // the dock's Send at the foot of a phone's screen submits with no button: the usual routing
    if (!(e.nativeEvent as SubmitEvent).submitter) route.current = 'agents';
    const found: Errors = {};
    rows.forEach((row, i) => Object.assign(found, rowErrors(i, row)));
    if (!normalizePhone(draft.phone)) found.phone = BAD_PHONE;
    if (draft.email.trim() && !isEmail(draft.email.trim())) found.email = BAD_EMAIL;
    setErrors(found);
    if (Object.keys(found).length) {
      const n = Object.keys(found).length;
      setSummary({ text: n === 1 ? 'One thing to fix before we can send this.' : `${n} things to fix before we can send this.`, fields: true });
      return;
    }

    busy.current = true;
    setSendingTo(route.current);
    setPending(true);
    setSummary(null);
    try {
      const r = await sendEnquiryAction({
        tripId,
        fromSeq: choice.part.from,
        toSeq: choice.part.to,
        seats: seats.map((s) => s.label),
        passengers: rows.map((row) => ({ name: row.name, age: row.age, gender: row.gender })),
        phone: draft.phone,
        email: draft.email,
        ...(route.current === 'team' ? { route: 'team' as const } : {}),
      });
      if (r.ok) {
        drafts.delete(draftKey);
        router.push(route.current === 'team' ? `/account/chats?e=${r.id}&sent=1` : `/account/enquiries/${r.id}?sent=1`);
        return; // stays "Sending" until the page changes
      }
      if (r.signIn) {
        // signed out since the page loaded: log in and come back to this very step
        window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      // a passengers problem has no one field to point at: it goes in the message at the top
      const { form, seats: seatProblem, passengers: peopleProblem, ...fields } = r.errors;
      setErrors(fields);
      if (seatProblem) {
        // a seat was taken since the map loaded: fetch the map again (the taken seat comes off, with a note)
        router.refresh();
        setSummary({ text: `${seatProblem} Your other details are kept.`, seats: true });
      } else {
        const n = Object.keys(fields).length;
        setSummary(
          form || peopleProblem
            ? { text: [form, peopleProblem].filter(Boolean).join(' '), existingId: r.existingId, myTrips: r.myTrips }
            : { text: n === 1 ? 'One thing to fix before we can send this.' : `${n} things to fix before we can send this.`, fields: true },
        );
      }
    } catch {
      setSummary({ text: 'Not sent: we could not reach Bus Radio. Check your connection and press Send enquiry again. What you typed is kept.' });
    }
    busy.current = false;
    setPending(false);
  }

  const err = (key: string) => errors[key];
  const describe = (key: string, extra?: string) => [err(key) ? `${fieldId(key)}-err` : '', extra ?? ''].filter(Boolean).join(' ') || undefined;
  const listed = Object.entries(errors);
  // a list of field problems goes once they are all fixed; a message from the server stays
  const shown = summary && !(summary.fields && listed.length === 0) ? summary : null;

  return (
    <form className="bk-enq" id={ENQUIRY_FORM_ID} onSubmit={submit} noValidate aria-busy={pending || undefined}>
      {shown ? (
        <div className="bk-enq__alert" role="alert" tabIndex={-1} ref={summaryRef}>
          <AlertIcon />
          <div>
            <p className="bk-enq__alert-t">
              {shown.fields ? (listed.length === 1 ? 'One thing to fix before we can send this.' : `${listed.length} things to fix before we can send this.`) : shown.text}
            </p>
            {listed.length ? (
              <ul className="bk-enq__alert-list">
                {listed.map(([key, msg]) => (
                  <li key={key}>
                    <a href={`#${fieldId(key)}`}>{labelOf(key, seats.map((s) => s.label))}: {msg}</a>
                  </li>
                ))}
              </ul>
            ) : null}
            {shown.existingId ? (
              <a className="bk-enq__alert-link" href={`/account/enquiries/${shown.existingId}`}>
                Open it in Enquiries
              </a>
            ) : shown.myTrips ? (
              <a className="bk-enq__alert-link" href="/account/enquiries">
                Open Enquiries
              </a>
            ) : null}
            {shown.seats ? <p className="bk-enq__alert-more">Pick another seat in step 1, then send again.</p> : null}
          </div>
        </div>
      ) : null}

      <p className="bk-enq__hold">
        <InfoIcon />
        <span>
          <strong>Your seats are held only once an agent or our team picks up your enquiry.</strong> You pay nothing now.
        </span>
      </p>

      <h3 className="bk-enq__h">Who is travelling</h3>
      <div className="bk-enq__people">
        {seats.map((seat, i) => {
          const row = rows[i];
          const k = (f: 'name' | 'age' | 'gender') => `passenger.${i}.${f}`;
          return (
            <fieldset className="bk-pax" key={seat.label}>
              <legend className="bk-pax__legend">
                <span>Passenger {i + 1}</span>
                <span className="bk-pax__seat">
                  Seat <b>{seat.label}</b>
                </span>
              </legend>
              <div className="bk-pax__grid">
                <div className="bk-fld bk-fld--name">
                  <label className="bk-fld__label" htmlFor={fieldId(k('name'))}>
                    Full name
                  </label>
                  <input
                    id={fieldId(k('name'))}
                    className="bk-input"
                    value={row.name}
                    maxLength={MAX_NAME}
                    autoComplete={i === 0 ? 'name' : 'off'}
                    autoCapitalize="words"
                    aria-invalid={err(k('name')) ? true : undefined}
                    aria-describedby={describe(k('name'))}
                    onChange={(e) => {
                      setRow(i, { name: e.target.value });
                      clear(k('name'));
                    }}
                    onBlur={(e) => onBlur(k('name'), e.target.value)}
                  />
                  <FieldErr id={`${fieldId(k('name'))}-err`} msg={err(k('name'))} />
                </div>
                <div className="bk-fld bk-fld--age">
                  <label className="bk-fld__label" htmlFor={fieldId(k('age'))}>
                    Age
                  </label>
                  <input
                    id={fieldId(k('age'))}
                    className="bk-input"
                    value={row.age}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={3}
                    autoComplete="off"
                    aria-invalid={err(k('age')) ? true : undefined}
                    aria-describedby={describe(k('age'))}
                    onChange={(e) => {
                      setRow(i, { age: e.target.value.replace(/\D/g, '') });
                      clear(k('age'));
                    }}
                    onBlur={(e) => onBlur(k('age'), e.target.value)}
                  />
                  <FieldErr id={`${fieldId(k('age'))}-err`} msg={err(k('age'))} />
                </div>
                <div className="bk-fld bk-fld--gender" role="radiogroup" aria-labelledby={`${uid}-g${i}`} aria-describedby={describe(k('gender'))}>
                  <span className="bk-fld__label" id={`${uid}-g${i}`}>
                    Gender
                  </span>
                  <div className={`bk-gseg${err(k('gender')) ? ' bk-gseg--bad' : ''}`} id={fieldId(k('gender'))} tabIndex={-1}>
                    {GENDERS.map((g) => (
                      <label key={g.id} className="bk-gseg__opt">
                        <input
                          type="radio"
                          name={`${uid}-gender-${i}`}
                          value={g.id}
                          checked={row.gender === g.id}
                          onChange={() => {
                            setRow(i, { gender: g.id });
                            clear(k('gender'));
                          }}
                        />
                        <span>{g.label}</span>
                      </label>
                    ))}
                  </div>
                  <FieldErr id={`${fieldId(k('gender'))}-err`} msg={err(k('gender'))} />
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>

      <h3 className="bk-enq__h">How we reach you</h3>
      <div className="bk-enq__contact">
        <div className="bk-fld">
          <label className="bk-fld__label" htmlFor={fieldId('phone')}>
            Mobile number
          </label>
          <p className="bk-fld__help" id={`${uid}-phone-help`}>
            Our team calls or messages you here about seats and payment.
          </p>
          <input
            id={fieldId('phone')}
            className="bk-input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={draft.phone}
            maxLength={20}
            aria-invalid={err('phone') ? true : undefined}
            aria-describedby={describe('phone', `${uid}-phone-help`)}
            onChange={(e) => {
              setDraft((d) => ({ ...d, phone: e.target.value }));
              clear('phone');
            }}
            onBlur={(e) => onBlur('phone', e.target.value)}
          />
          <FieldErr id={`${fieldId('phone')}-err`} msg={err('phone')} />
        </div>
        <div className="bk-fld">
          <label className="bk-fld__label" htmlFor={fieldId('email')}>
            Email <span className="bk-fld__opt">(optional)</span>
          </label>
          <p className="bk-fld__help" id={`${uid}-email-help`}>
            For a copy of your ticket.
          </p>
          <input
            id={fieldId('email')}
            className="bk-input"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={draft.email}
            maxLength={191}
            aria-invalid={err('email') ? true : undefined}
            aria-describedby={describe('email', `${uid}-email-help`)}
            onChange={(e) => {
              setDraft((d) => ({ ...d, email: e.target.value }));
              clear('email');
            }}
            onBlur={(e) => onBlur('email', e.target.value)}
          />
          <FieldErr id={`${fieldId('email')}-err`} msg={err('email')} />
        </div>
      </div>

      {routing ? (
        <div className="bk-enq__who" role="note" aria-labelledby={`${uid}-who`}>
          <span className="bk-enq__who-icon" aria-hidden="true">
            <PhoneIcon />
          </span>
          <div>
            <p className="bk-enq__who-k" id={`${uid}-who`}>
              Who will contact you
            </p>
            <p className="bk-enq__who-v">{routingLine(routing)}</p>
            <p className="bk-enq__who-x">They confirm your seats with the bus, hold them and send a UPI payment request. You pay nothing now.</p>
          </div>
        </div>
      ) : null}

      <div className="bk-enq__send">
        <button
          type="submit"
          className="bk-btn bk-enq__go"
          aria-disabled={pending || undefined}
          onClick={() => {
            route.current = 'agents';
          }}
        >
          {pending && sendingTo === 'agents' ? 'Sending…' : `Send enquiry for ${plural(seats.length, 'seat')}`}
        </button>
        <p className="bk-enq__fine">
          Quoted {quoteWords(seats, inr)}
          {seats.some((s) => s.note) ? ', with seats free part of the way priced if the conductor agrees' : ''}. Our team confirms the fare before you pay.
        </p>
        <div className="bk-enq__alt">
          <button
            type="submit"
            className="bk-btn bk-btn--line bk-enq__team"
            aria-disabled={pending || undefined}
            aria-describedby={`${uid}-team-help`}
            onClick={() => {
              route.current = 'team';
            }}
          >
            <ChatIcon />
            {pending && sendingTo === 'team' ? 'Sending…' : 'Chat with our ticket team instead'}
          </button>
          <p className="bk-enq__fine" id={`${uid}-team-help`}>
            Sends the same enquiry straight to our ticket team and opens a chat with them in Chats.
          </p>
        </div>
      </div>
    </form>
  );
}

function FieldErr({ id, msg }: { id: string; msg?: string }) {
  if (!msg) return null;
  return (
    <p className="bk-fld__err" id={id}>
      <AlertIcon />
      {msg}
    </p>
  );
}

/** A field key in words, for the list of problems: "Passenger 2 (S1), age". */
function labelOf(key: string, labels: string[]): string {
  const m = /^passenger\.(\d+)\.(name|age|gender)$/.exec(key);
  if (m) {
    const i = Number(m[1]);
    const what = m[2] === 'name' ? 'name' : m[2];
    return `Passenger ${i + 1} (${labels[i] ?? 'seat'}), ${what}`;
  }
  if (key === 'phone') return 'Mobile number';
  if (key === 'email') return 'Email';
  if (key === 'passengers') return 'Passengers';
  return 'Details';
}
