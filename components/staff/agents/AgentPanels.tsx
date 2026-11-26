'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { CheckIcon, PowerIcon } from '@/components/icons';
import { bpsWords, percentToBps } from '@/lib/domain/queue';
import { approveAgentAction, setAgentCommissionAction, setAgentStatusAction, type AgentActionResult } from '@/lib/server/agent-actions';
import Button from '../Button';
import { toast } from '../Toast';

/* The admin's controls on an agent's page: approve (only once the number is checked by a call),
   switch off or on (asks once, in place), and the agent's own commission rate. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

async function call(run: () => Promise<AgentActionResult>): Promise<AgentActionResult> {
  try {
    return (await run()) ?? { ok: false, error: OFFLINE };
  } catch {
    return { ok: false, error: OFFLINE };
  }
}

function useRefresh() {
  const router = useRouter();
  const [, start] = useTransition();
  return () => start(() => router.refresh());
}

/** Approve a waiting agent: the tick says the admin called the number and it is theirs. */
export function ApprovePanel({ agent }: { agent: { id: number; name: string; phone: string } }) {
  const refresh = useRefresh();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    if (!checked) {
      setError('Call them first, then tick the box.');
      return;
    }
    setBusy(true);
    setError(null);
    const r = await call(() => approveAgentAction(agent.id, true));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    toast(`${firstName(agent.name)} is approved and can sign in now`);
    refresh();
  }

  return (
    <section className="fp-sec" aria-labelledby="ag-h-approve" id="ag-approve">
      <div className="fp-sec__head">
        <div className="fp-sec__text">
          <h2 className="fp-sec__title" id="ag-h-approve">
            Approve
          </h2>
          <p className="fp-sec__desc">
            Call {agent.phone} and check it is {firstName(agent.name)}’s number. Once approved they sign in and get the enquiries for their city.
          </p>
        </div>
      </div>
      <div className="fp-sec__body ag-approve">
        <label className="ag-check">
          <input
            type="checkbox"
            checked={checked}
            disabled={busy}
            aria-describedby={error ? 'ag-approve-error' : undefined}
            onChange={(e) => {
              setChecked(e.target.checked);
              setError(null);
            }}
          />
          <span>I called and checked this number</span>
        </label>
        {error ? (
          <p className="ag-error" id="ag-approve-error" role="alert">
            {error}
          </p>
        ) : null}
        <div>
          <Button variant="primary" icon={CheckIcon} loading={busy} onClick={approve}>
            {busy ? 'Approving' : 'Approve agent'}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Switch an approved agent off (signed out everywhere, no more enquiries) or back on. */
export function AgentAccessPanel({ agent }: { agent: { id: number; name: string; status: 'active' | 'disabled' } }) {
  const refresh = useRefresh();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const on = agent.status === 'active';
  const first = firstName(agent.name);

  useEffect(() => {
    if (asking) boxRef.current?.querySelector<HTMLButtonElement>('button:last-child')?.focus();
  }, [asking]);

  async function change(status: 'active' | 'disabled') {
    setBusy(true);
    setError(null);
    const r = await call(() => setAgentStatusAction(agent.id, status));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setAsking(false);
    toast(status === 'disabled' ? `${first} is switched off` : `${first} is switched on`);
    refresh();
  }

  return (
    <section className="fp-sec" aria-labelledby="ag-h-access" id="ag-access">
      <div className="fp-sec__head">
        <div className="fp-sec__text">
          <h2 className="fp-sec__title" id="ag-h-access">
            Account
          </h2>
          <p className="fp-sec__desc">
            {on
              ? 'Switching off signs them out everywhere. They stop getting enquiries; the ones they have stay theirs until you take them back.'
              : `${first} is switched off and cannot sign in.`}
          </p>
        </div>
      </div>
      <div className="fp-sec__body">
        {error ? (
          <p className="ag-error" role="alert">
            {error}
          </p>
        ) : null}
        {!on ? (
          <Button icon={PowerIcon} loading={busy} onClick={() => change('active')}>
            Switch on
          </Button>
        ) : asking ? (
          <div className="ag-confirm" ref={boxRef} role="group" aria-label="Switch off">
            <span className="ag-confirm__text">Switch {first} off and sign them out?</span>
            <Button variant="danger" size="sm" loading={busy} onClick={() => change('disabled')}>
              Switch off
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAsking(false)}>
              Keep on
            </Button>
          </div>
        ) : (
          <Button variant="danger" icon={PowerIcon} onClick={() => setAsking(true)}>
            Switch off
          </Button>
        )}
      </div>
    </section>
  );
}

/** The agent's own commission rate as a percent, or blank for the default. */
export function CommissionRatePanel({ agent, defaultBps }: { agent: { id: number; commissionBps: number | null }; defaultBps: number }) {
  const refresh = useRefresh();
  const saved = agent.commissionBps === null ? '' : String(agent.commissionBps / 100);
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = value.trim() !== saved;
  const typed = value.trim() === '' ? null : percentToBps(value);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!dirty || busy) return;
    setBusy(true);
    setError(null);
    const r = await call(() => setAgentCommissionAction(agent.id, value));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    toast(value.trim() === '' ? 'Commission set to the default' : `Commission set to ${bpsWords(typed ?? 0)}`);
    refresh();
  }

  const defaultWords = defaultBps > 0 ? `the default, ${bpsWords(defaultBps)}` : 'the default, not set yet (0 %)';
  return (
    <section className="fp-sec" aria-labelledby="ag-h-rate" id="ag-rate">
      <div className="fp-sec__head">
        <div className="fp-sec__text">
          <h2 className="fp-sec__title" id="ag-h-rate">
            Commission rate
          </h2>
          <p className="fp-sec__desc">On each ticket they refer, earned when it is confirmed. Leave blank for {defaultWords}.</p>
        </div>
      </div>
      <form className="fp-sec__body ag-rate" onSubmit={save} noValidate>
        <div className="st-field">
          <label className="st-field__label" htmlFor="ag-rate-input">
            Rate in %
          </label>
          <input
            id="ag-rate-input"
            className="st-input"
            inputMode="decimal"
            autoComplete="off"
            maxLength={6}
            placeholder={defaultBps > 0 ? String(defaultBps / 100) : '0'}
            value={value}
            disabled={busy}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'ag-rate-error' : 'ag-rate-hint'}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
          />
        </div>
        <Button type="submit" loading={busy} disabled={!dirty}>
          {busy ? 'Saving' : 'Save rate'}
        </Button>
        {error ? (
          <p className="ag-error" id="ag-rate-error" role="alert">
            {error}
          </p>
        ) : (
          <p className="ag-rate__hint sf-none" id="ag-rate-hint">
            0 to 50, like 2.5.
          </p>
        )}
      </form>
    </section>
  );
}
