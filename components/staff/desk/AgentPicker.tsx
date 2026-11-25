'use client';

import { Field } from '../Field';

/* "Referred by": an active agent who sent this passenger, for commission later. Optional. */

export type AgentOption = { id: number; name: string };

export default function AgentPicker({
  id,
  agents,
  value,
  error,
  onChange,
}: {
  id: string;
  agents: AgentOption[];
  value: number | null;
  error?: string;
  onChange: (id: number | null) => void;
}) {
  if (agents.length === 0) {
    return (
      <div className="st-field">
        <p className="st-field__label">
          Referred by <span className="st-field__opt">Optional</span>
        </p>
        <p className="dk-none">No agents yet</p>
      </div>
    );
  }
  return (
    <Field id={id} label="Referred by" optional error={error}>
      {(control) => (
        <select {...control} className="st-select" value={value ?? ''} onChange={(e) => onChange(Number(e.target.value) || null)}>
          <option value="">No agent</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
