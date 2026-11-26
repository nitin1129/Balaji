'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AlertIcon, ArrowDownIcon, ArrowUpIcon, LockIcon, PencilIcon, PlusIcon, WalletIcon } from '@/components/icons';
import { formatPaise } from '@/lib/domain/upi';
import { formatIstDateTime } from '@/lib/format';
import type { UpiEditor, UpiIdRow } from '@/lib/server/upi';
import { moveUpiAction, saveUpiAction, setRotationAction, setUpiFlagsAction, setUpiGrantAction } from '@/lib/server/upi-actions';
import Badge from '../Badge';
import Button from '../Button';
import EmptyState from '../EmptyState';
import { Field, Switch } from '../Field';
import { toast } from '../Toast';

/* The UPI IDs customers pay into: the list in its order (the order Pay uses with rotation off), each
   with its payee name, how often it was used and what came in; switch on or off, lock (admin), move,
   edit. An ID is never deleted: switched off, it keeps its history. Rotation and who may edit are the
   admin's. A granted team member or conductor sees the same list, with locked IDs read-only. */

const OFFLINE = 'Not saved. Check the connection and try again.';
type Errors = Record<string, string>;
type Draft = { id?: number; vpa: string; payee: string; label: string };
const EMPTY: Draft = { vpa: '', payee: '', label: '' };

export default function UpiList({
  rows,
  admin,
  rotation,
  editors,
}: {
  rows: UpiIdRow[];
  admin: boolean;
  rotation: boolean;
  editors: UpiEditor[] | null;
}) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [rot, setRot] = useState(rotation);
  const refresh = () => startRefresh(() => router.refresh());

  async function run(key: string, fn: () => Promise<{ ok: true } | { ok: false; errors: Errors }>, done?: string) {
    setBusy(key);
    try {
      const r = await fn();
      if (!r.ok) {
        toast(r.errors.form ?? Object.values(r.errors)[0] ?? OFFLINE, 'error');
        return false;
      }
      if (done) toast(done);
      refresh();
      return true;
    } catch {
      toast(OFFLINE, 'error');
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setBusy('save');
    setErrors({});
    try {
      const r = await saveUpiAction(draft);
      if (!r.ok) setErrors(r.errors);
      else {
        toast(draft.id ? 'UPI ID saved' : 'UPI ID added');
        setDraft(null);
        refresh();
      }
    } catch {
      setErrors({ form: OFFLINE });
    }
    setBusy(null);
  }

  const form = draft ? (
    <form className="py-upiform" onSubmit={save} aria-label={draft.id ? 'Edit UPI ID' : 'Add a UPI ID'}>
      <div className="py-upiform__grid">
        <Field id="upi-vpa" label="UPI ID" hint="As the bank shows it, like busradio@okaxis." error={errors.vpa}>
          {(c) => (
            <input
              {...c}
              className="st-input st-input--mono"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="email"
              maxLength={100}
              value={draft.vpa}
              onChange={(e) => setDraft({ ...draft, vpa: e.target.value })}
              data-autofocus
            />
          )}
        </Field>
        <Field id="upi-payee" label="Name in the UPI app" hint="The account holder’s name, as customers will see it." error={errors.payee}>
          {(c) => <input {...c} className="st-input" autoComplete="off" maxLength={60} value={draft.payee} onChange={(e) => setDraft({ ...draft, payee: e.target.value })} />}
        </Field>
        <Field id="upi-label" label="Label" optional hint="For staff only, like “Axis current account”." error={errors.label}>
          {(c) => <input {...c} className="st-input" autoComplete="off" maxLength={64} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />}
        </Field>
      </div>
      {errors.form ? (
        <p className="st-field__error" role="alert">
          <AlertIcon />
          {errors.form}
        </p>
      ) : null}
      <div className="py-upiform__acts">
        <Button
          variant="ghost"
          onClick={() => {
            setDraft(null);
            setErrors({});
          }}
        >
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy === 'save'}>
          {draft.id ? 'Save UPI ID' : 'Add UPI ID'}
        </Button>
      </div>
    </form>
  ) : null;

  return (
    <>
      {admin ? (
        <section className="st-panel" aria-labelledby="py-rot">
          <div className="py-rotation">
            <Switch
              id="py-rot"
              label="Rotation"
              hint={rot ? 'Each new pay request uses the next active ID, so payments spread evenly.' : 'Every pay request uses the first active ID in the list.'}
              checked={rot}
              disabled={busy === 'rot'}
              onChange={async (on) => {
                setRot(on);
                const ok = await run('rot', () => setRotationAction(on), on ? 'Rotation on' : 'Rotation off');
                if (!ok) setRot(!on);
              }}
            />
          </div>
        </section>
      ) : null}

      <section className="st-panel" aria-labelledby="py-list">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="py-list">
            UPI IDs
          </h2>
          {!draft ? (
            <Button size="sm" icon={PlusIcon} onClick={() => setDraft({ ...EMPTY })}>
              Add UPI ID
            </Button>
          ) : null}
        </div>
        {draft && !draft.id ? form : null}
        {rows.length === 0 && !draft ? (
          <EmptyState icon={WalletIcon} title="No UPI IDs yet" action={<Button variant="primary" icon={PlusIcon} onClick={() => setDraft({ ...EMPTY })}>Add UPI ID</Button>}>
            Pay requests need at least one active UPI ID. Add the ones the business takes payments on.
          </EmptyState>
        ) : (
          <ul className="py-upis">
            {rows.map((r, i) => {
              const mayTouch = admin || !r.isLocked;
              return (
                <li key={r.id}>
                  <div className="py-upi" data-off={!r.isActive || undefined}>
                    <div className="py-upi__who">
                      <p className="py-upi__vpa py-mono">{r.vpa}</p>
                      <p className="py-upi__payee">
                        {r.payee}
                        {r.label ? <span className="py-muted">, {r.label}</span> : null}
                      </p>
                      <p className="py-upi__stats py-num">
                        {r.requests} pay {r.requests === 1 ? 'request' : 'requests'}, {formatPaise(r.takingsPaise)} received
                        {r.lastUsedAt ? `, last used ${formatIstDateTime(new Date(r.lastUsedAt))}` : ', not used yet'}
                      </p>
                      <div className="py-upi__tags">
                        {r.isActive ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Switched off</Badge>}
                        {r.isLocked ? (
                          <span className="py-lock">
                            <LockIcon />
                            Locked
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="py-upi__acts">
                      {mayTouch ? (
                        <Switch
                          id={`py-on-${r.id}`}
                          label={r.isActive ? 'On' : 'Off'}
                          checked={r.isActive}
                          disabled={busy !== null}
                          onChange={(on) => run(`on-${r.id}`, () => setUpiFlagsAction(r.id, { isActive: on }), on ? `${r.vpa} switched on` : `${r.vpa} switched off`)}
                        />
                      ) : null}
                      {admin ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={LockIcon}
                          aria-pressed={r.isLocked}
                          disabled={busy !== null}
                          onClick={() => run(`lock-${r.id}`, () => setUpiFlagsAction(r.id, { isLocked: !r.isLocked }), r.isLocked ? `${r.vpa} unlocked` : `${r.vpa} locked`)}
                        >
                          {r.isLocked ? 'Unlock' : 'Lock'}
                        </Button>
                      ) : null}
                      {mayTouch ? (
                        <Button size="sm" variant="ghost" icon={PencilIcon} disabled={busy !== null} onClick={() => setDraft({ id: r.id, vpa: r.vpa, payee: r.payee, label: r.label ?? '' })}>
                          Edit
                        </Button>
                      ) : null}
                      {mayTouch && rows.length > 1 ? (
                        <span className="py-upi__order">
                          <button type="button" className="st-iconbtn" disabled={i === 0 || busy !== null} onClick={() => run(`mv-${r.id}`, () => moveUpiAction(r.id, 'up'))} aria-label={`Move ${r.vpa} up`}>
                            <ArrowUpIcon />
                          </button>
                          <button type="button" className="st-iconbtn" disabled={i === rows.length - 1 || busy !== null} onClick={() => run(`mv-${r.id}`, () => moveUpiAction(r.id, 'down'))} aria-label={`Move ${r.vpa} down`}>
                            <ArrowDownIcon />
                          </button>
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {draft?.id === r.id ? form : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editors ? (
        <section className="st-panel" aria-labelledby="py-who">
          <div className="st-panel__head">
            <h2 className="st-panel__title" id="py-who">
              Who may edit UPI IDs
            </h2>
            <p className="st-panel__meta">They can add IDs and change or switch off unlocked ones. Never a locked one.</p>
          </div>
          {editors.length === 0 ? (
            <p className="py-muted" style={{ padding: 'var(--st-4) var(--st-5)' }}>
              No ticket team members or conductors yet.
            </p>
          ) : (
            <ul className="py-editors">
              {editors.map((e) => (
                <li key={e.id}>
                  <Switch
                    id={`py-grant-${e.id}`}
                    label={e.name}
                    hint={e.role === 'team' ? 'Ticket team' : 'Conductor'}
                    checked={e.canEditUpi}
                    disabled={busy !== null}
                    onChange={(on) => run(`grant-${e.id}`, () => setUpiGrantAction(e.id, on), on ? `${e.name} may edit UPI IDs` : `${e.name} may no longer edit UPI IDs`)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </>
  );
}
