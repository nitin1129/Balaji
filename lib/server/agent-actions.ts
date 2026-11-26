'use server';

import { revalidatePath } from 'next/cache';
import { percentToBps } from '@/lib/domain/queue';
import { AgentError, AgentSignupError, approveAgent, setAgentCommission, setAgentStatus, signUpAgent } from '@/lib/server/agents';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { SignupError } from '@/lib/server/users';

/* The agent sign-up form (public: there is no one signed in to check) and the admin's agent page.
   Readable errors come back, never thrown. */

export type AgentSignupField = 'name' | 'phone' | 'email' | 'password' | 'city' | 'businessName' | 'address';
export type AgentSignupState = {
  done: boolean;
  phone: string;
  errors: Partial<Record<AgentSignupField | 'form', string>>;
  values: { name: string; phone: string; email: string; city: string; businessName: string; address: string };
};

const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').slice(0, max);

/** /signup/agent: create the waiting account. They sign in once the admin has called and approved. */
export async function signUpAgentAction(_prev: AgentSignupState, formData: FormData): Promise<AgentSignupState> {
  const values = {
    name: text(formData, 'name', 191),
    phone: text(formData, 'phone', 32),
    email: text(formData, 'email', 191),
    city: text(formData, 'city', 128),
    businessName: text(formData, 'businessName', 191),
    address: text(formData, 'address', 520),
  };
  const password = String(formData.get('password') ?? '');
  try {
    await signUpAgent({ ...values, password });
  } catch (error) {
    if (error instanceof SignupError || error instanceof AgentSignupError) return { done: false, phone: '', errors: { [error.field]: error.message }, values };
    logError('Agent sign-up failed', error);
    return { done: false, phone: '', errors: { form: 'We couldn’t send your details just now. Try again in a minute.' }, values };
  }
  revalidatePath('/admin/agents');
  return { done: true, phone: values.phone, errors: {}, values };
}

export type AgentActionResult = { ok: true } | { ok: false; error: string };

const OOPS = 'Not saved. Something went wrong on our side. Try again in a minute.';
const idOf = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

async function run(label: string, id: number, work: () => Promise<void>): Promise<AgentActionResult> {
  try {
    await work();
  } catch (error) {
    if (error instanceof AgentError) return { ok: false, error: error.message };
    logError(label, error);
    return { ok: false, error: OOPS };
  }
  revalidatePath('/admin/agents');
  revalidatePath(`/admin/agents/${id}`);
  return { ok: true };
}

/** Approve a waiting agent, once the admin has ticked that they called and checked the number. */
export async function approveAgentAction(agentId: unknown, verifiedByCall: unknown): Promise<AgentActionResult> {
  const me = await requireRole('admin');
  const id = idOf(agentId);
  return run('Approving an agent failed', id, () => approveAgent(id, { verifiedByCall: verifiedByCall === true }, me.id));
}

/** Switch an approved agent off (signed out everywhere) or back on. */
export async function setAgentStatusAction(agentId: unknown, status: unknown): Promise<AgentActionResult> {
  const me = await requireRole('admin');
  const id = idOf(agentId);
  if (status !== 'active' && status !== 'disabled') return { ok: false, error: 'Pick on or off.' };
  return run('Switching an agent failed', id, () => setAgentStatus(id, status, me.id));
}

/** The agent's own commission rate as a percent ("2.5"), or blank for the default. */
export async function setAgentCommissionAction(agentId: unknown, percent: unknown): Promise<AgentActionResult> {
  const me = await requireRole('admin');
  const id = idOf(agentId);
  const raw = typeof percent === 'string' ? percent.trim() : '';
  const bps = raw === '' ? null : percentToBps(raw);
  if (raw !== '' && bps === null) return { ok: false, error: 'Pick a rate from 0 % to 50 %, like 2.5, or leave it blank for the default.' };
  return run('Setting a commission rate failed', id, () => setAgentCommission(id, bps, me.id));
}
