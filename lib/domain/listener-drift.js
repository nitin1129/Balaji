/*
 * The 3-digit number added to the real listener count before anyone but an admin sees it.
 * It depends only on the time, so every visitor gets the same figure at the same moment; it glides
 * from one value to the next over each 15-minute slot (no jumps) and always stays within 100–999.
 * Plain JS so both the server (lib/server/listeners.ts) and the radio engine can use it.
 */

const SLOT_MS = 15 * 60 * 1000;

/** A steady pseudo-random 100–999 for a slot number (the same slot always gives the same value). */
function slotValue(slot) {
  let t = (slot * 2654435761) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  t = (t ^ (t >>> 14)) >>> 0;
  return 100 + (t % 900);
}

/** The drift at a moment (milliseconds since 1970): 100–999, eased between slot values. */
export function listenerDrift(ms) {
  const pos = ms / SLOT_MS;
  const slot = Math.floor(pos);
  const f = pos - slot;
  const ease = f * f * (3 - 2 * f);
  const a = slotValue(slot), b = slotValue(slot + 1);
  return Math.round(a + (b - a) * ease);
}
