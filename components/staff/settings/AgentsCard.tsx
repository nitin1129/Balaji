'use client';

import { bpsWords, percentToBps } from '@/lib/domain/queue';
import type { Settings } from '@/lib/server/settings';
import { Field } from '../Field';
import SettingsCard from './SettingsCard';

/* The default commission for agents, typed as a percent (2.5) and kept in basis points (250). An
   agent's own rate, set on their page, wins over it. */

export default function AgentsCard({ settings }: { settings: Settings }) {
  const initial = { agentCommissionBps: String(settings.agentCommissionBps / 100) };
  return (
    <SettingsCard
      id="set-agents"
      group="agents"
      title="Agent commission"
      description="What agents earn on each ticket they refer, unless their own page sets another rate."
      initial={initial}
      fromSettings={(s) => ({ agentCommissionBps: String(s.agentCommissionBps / 100) })}
      // sent as basis points; anything that is not a rate goes as typed, so the server says what is wrong
      toInput={(d) => {
        const bps = percentToBps(d.agentCommissionBps as string);
        return { agentCommissionBps: bps === null ? (d.agentCommissionBps as string) : String(bps) };
      }}
      savedText={(s) => `Saved. Agents earn ${bpsWords(s.agentCommissionBps)} by default.`}
      preview={(d) => {
        const bps = percentToBps(d.agentCommissionBps as string) ?? settings.agentCommissionBps;
        return (
          <figure className="set-preview" aria-label="Preview: on a ₹1,000 ticket">
            <figcaption className="set-preview__label">On a ₹1,000 ticket</figcaption>
            <div className="set-preview__body">
              <p className="set-muted">{bps === 0 ? 'No commission yet. Set a rate above 0 % to start paying agents.' : `The agent earns ₹${Math.floor((100000 * bps) / 10000 / 100)} (${bpsWords(bps)}).`}</p>
            </div>
          </figure>
        );
      }}
    >
      {({ draft, set, errors, busy }) => (
        <Field id="set-agents-agentCommissionBps" label="Default commission" error={errors.agentCommissionBps} hint="0 to 50 %, like 2.5.">
          {(c) => (
            <div className="set-affix">
              <input
                {...c}
                className="st-input set-affix__input"
                inputMode="decimal"
                autoComplete="off"
                maxLength={5}
                value={draft.agentCommissionBps as string}
                disabled={busy}
                onChange={(e) => set('agentCommissionBps', e.target.value.replace(/[^\d.]/g, ''))}
              />
              <span className="set-affix__unit" aria-hidden="true">
                %
              </span>
            </div>
          )}
        </Field>
      )}
    </SettingsCard>
  );
}
