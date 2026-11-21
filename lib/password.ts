/* A strong password the admin can hand over: 16 random characters in four groups of four,
   "kT7m-Qx4p-Rw9z-Hc3n", about 90 bits. No 0/O, 1/l/I, so it survives being read out over the
   phone. Uses the Web Crypto API, so it runs in the browser and in Node alike. Never stored. */

const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const ALL = LOWER + UPPER + DIGITS;

/** A uniformly random index below `n`, without the bias of a plain modulo. */
function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

export function generatePassword(): string {
  for (;;) {
    const chars = Array.from({ length: 16 }, () => ALL[randomBelow(ALL.length)]);
    const p = chars.join('');
    // keep only those with every kind, so no rule anywhere ever rejects it
    if (/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p)) return p.match(/.{4}/g)!.join('-');
  }
}
