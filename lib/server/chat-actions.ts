'use server';

import { ROLES } from '@/lib/roles';
import { ChatError, postScreenshot, postText, type ChatMessage } from '@/lib/server/chat';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { UploadError } from '@/lib/server/uploads';
// step 7: a screenshot in a chat becomes a payment to check (registers the onScreenshot hook)
import '@/lib/server/payment-hooks';

/* The chat's two sends. Polling is a GET route handler (app/api/chat/[threadId]), not an action:
   actions run one at a time per page and would hold up typing. Who may write is checked again
   inside postText / postScreenshot from the enquiry row, every time. */

export type SendResult = { ok: true; message: ChatMessage } | { ok: false; error: string };

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

function refusal(error: unknown): SendResult {
  if (error instanceof ChatError || error instanceof UploadError) return { ok: false, error: error.message };
  logError('Sending a chat message failed', error);
  return { ok: false, error: 'That did not send. Try again.' };
}

export async function sendChatTextAction(threadId: number, body: string): Promise<SendResult> {
  const me = await requireRole(...ROLES);
  if (!isId(threadId)) return { ok: false, error: 'This chat is not open to you.' };
  try {
    return { ok: true, message: await postText(threadId, typeof body === 'string' ? body : '', me) };
  } catch (error) {
    return refusal(error);
  }
}

export async function sendScreenshotAction(form: FormData): Promise<SendResult> {
  const me = await requireRole(...ROLES);
  const threadId = Number(form.get('threadId'));
  const file = form.get('file');
  if (!isId(threadId)) return { ok: false, error: 'This chat is not open to you.' };
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Pick a screenshot first' };
  try {
    return { ok: true, message: await postScreenshot(threadId, file, me) };
  } catch (error) {
    return refusal(error);
  }
}
