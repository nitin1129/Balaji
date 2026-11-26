'use server';

import { revalidatePath } from 'next/cache';
import { CommissionError, payOut } from '@/lib/server/commission';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';

/* Paying an agent their commission: the admin only. */

export type PayOutResult = { ok: true; amountPaise: number } | { ok: false; errors: Record<string, string> };

export async function payOutAction(agentId: unknown, input: unknown): Promise<PayOutResult> {
  const me = await requireRole('admin');
  const f = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const aid = typeof agentId === 'number' && Number.isSafeInteger(agentId) && agentId > 0 ? agentId : 0;
  try {
    const r = await payOut(
      aid,
      {
        utr: typeof f.utr === 'string' ? f.utr.slice(0, 40) : undefined,
        note: typeof f.note === 'string' ? f.note.slice(0, 400) : undefined,
        expectPaise: typeof f.expectPaise === 'number' && Number.isSafeInteger(f.expectPaise) ? f.expectPaise : undefined,
      },
      me.id,
    );
    revalidatePath('/admin', 'layout');
    revalidatePath('/agent', 'layout');
    return { ok: true, amountPaise: r.amountPaise };
  } catch (error) {
    if (error instanceof CommissionError) return { ok: false, errors: error.fields };
    logError('Paying out commission failed', error);
    return { ok: false, errors: { form: 'Not paid. Something went wrong on our side. Try again in a minute.' } };
  }
}
