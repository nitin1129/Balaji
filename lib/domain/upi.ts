/* UPI rules with no database: what a UPI ID looks like, the upi://pay link a UPI app opens, the short
   pay code, the UTR and the commission sum. Shared by the server, the pages and the tests. */

/** The booking-code alphabet (no 0, 1, I or O: read out over the phone without mistakes). */
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function secureRandom(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/** A UPI ID: `name@handle`, the name 2 to 64 of letters, digits, dot, dash or underscore, the handle 2 to 32 letters. */
export function isVpa(s: string): boolean {
  return typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}@[a-zA-Z][a-zA-Z0-9]{1,31}$/.test(s.trim());
}

/** A UPI ID as it is stored: trimmed and lower-cased. */
export function cleanVpa(raw: unknown): { ok: true; vpa: string } | { ok: false; error: string } {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!s) return { ok: false, error: 'Type the UPI ID, like busradio@okaxis.' };
  if (!isVpa(s)) return { ok: false, error: 'That is not a UPI ID. It looks like name@bank, for example busradio@okaxis.' };
  return { ok: true, vpa: s };
}

/** The payee name shown in the customer's UPI app: 2 to 60 characters, plain letters and spaces. */
export function cleanPayee(raw: unknown): { ok: true; payee: string } | { ok: false; error: string } {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (s.length < 2) return { ok: false, error: 'Type the name the UPI app should show, like Bus Radio Travels.' };
  if (s.length > 60) return { ok: false, error: 'Keep the name under 60 characters.' };
  if (!/^[\p{L}\p{N} .&'-]+$/u.test(s)) return { ok: false, error: 'Use letters, numbers, spaces and . & \' - only.' };
  return { ok: true, payee: s };
}

/** Paise as rupees with two decimals, for the `am` of a UPI link: 125000 -> "1250.00". */
export function upiAmount(paise: number): string {
  const p = Math.max(0, Math.round(paise));
  return `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`;
}

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** The `upi://pay` link: payee, name, amount in rupees, INR, and the booking code as the note. */
export function upiUri(p: { vpa: string; payee: string; amountPaise: number; note: string }): string {
  return `upi://pay?pa=${enc(p.vpa)}&pn=${enc(p.payee)}&am=${upiAmount(p.amountPaise)}&cu=INR&tn=${enc(p.note)}`;
}

/** The short pay link's code: 8 characters from the booking-code alphabet (40 bits). */
export function payCode(rand: (n: number) => number = secureRandom): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  return code;
}

/** Whether a string could be a pay code (checked before any database read). */
export function isPayCode(s: unknown): s is string {
  return typeof s === 'string' && /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(s);
}

/** Commission on a total at a rate in basis points, rounded down to the paisa. */
export function commissionFor(totalPaise: number, bps: number): number {
  if (!Number.isFinite(totalPaise) || !Number.isFinite(bps) || totalPaise <= 0 || bps <= 0) return 0;
  return Math.floor((Math.round(totalPaise) * Math.round(bps)) / 10_000);
}

/** A rate in basis points as people read it: 500 -> "5%", 333 -> "3.33%". */
export function bpsWords(bps: number): string {
  return `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}

/** Paise as rupees with paise when there are any: 6250 -> "₹62.50", 6200 -> "₹62". Negative keeps its sign. */
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? '−' : '';
  const p = Math.abs(Math.round(paise));
  const r = Math.floor(p / 100).toLocaleString('en-IN');
  const rest = p % 100;
  return `${sign}₹${r}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

/** The last 4 digits of a UTR, the only part that goes into logs. */
export const utrTail = (utr: string | null | undefined) => (utr ? utr.slice(-4) : null);

/** Reasons a checker can pick when sending a screenshot back. */
export const REJECT_REASONS = ['Amount does not match', 'Screenshot unclear', 'Payment not received'] as const;
