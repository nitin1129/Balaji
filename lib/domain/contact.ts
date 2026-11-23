/* How a phone number and an email are read, everywhere: at sign-in, sign-up, when staff and crew
   are added, and in the staff forms as soon as a field is left. Pure, so the browser and the server
   use the very same rules. lib/server/users re-exports these. */

/**
 * One stored form per phone number, so every way of typing it finds the same account.
 * Spaces, dashes, dots and brackets are dropped. An Indian mobile, typed bare or as +91, 91 or 0
 * followed by its 10 digits, is kept as those 10 digits (and must start with 6, 7, 8 or 9).
 * Any other number starting with + is kept in E.164 form: + then 8 to 15 digits.
 * Anything else is not a phone number: null. Used at sign-in, sign-up and when staff are added.
 */
export function normalizePhone(phone: string): string | null {
  if (typeof phone !== 'string') return null;
  const raw = phone.trim().replace(/[\s\-.()]/g, '');
  // 10 digits, optionally after +91, 91 or 0 (the only + this can match is +91)
  const indian = /^(?:\+91|91|0)?(\d{10})$/.exec(raw);
  if (indian) return /^[6-9]\d{9}$/.test(indian[1]) ? indian[1] : null;
  if (raw.startsWith('+91')) return null; // +91 with the wrong number of digits
  return /^\+[1-9]\d{7,14}$/.test(raw) ? raw : null;
}

/** What /signup says when the phone number cannot be used. */
export const BAD_PHONE = 'Enter a 10-digit mobile number';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Something with one @ and a dot after it, short enough to store: good enough to send mail to. */
export function isEmail(email: string): boolean {
  return email.length <= 191 && EMAIL.test(email);
}

/** What a field says when the email cannot be used. */
export const BAD_EMAIL = 'Type an email address, like name@example.com';
