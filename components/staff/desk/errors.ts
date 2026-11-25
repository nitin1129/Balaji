/* Where a refusal from the booking actions shows on the desk. While picking (`form`), a seat refusal
   that names a picked seat goes on that seat's row; once the seats are held there are no rows, so a
   seat refusal on "Payment received" stays for the panel's alert. Any seat refusal means the map
   changed under us, so the desk reads it again. */

export type DeskErrors = Record<string, string>;

export function routeErrors(errors: DeskErrors, phase: 'form' | 'held', labels: string[]): { errors: DeskErrors; refresh: boolean } {
  const out: DeskErrors = { ...errors };
  const refresh = Boolean(errors.seats) || Object.keys(errors).some((k) => k.startsWith('seat.'));
  if (phase === 'form' && errors.seats) {
    const named = labels.find((l) => new RegExp(`(^|[^A-Z0-9])${l.replace(/[^A-Z0-9]/gi, '')}([^A-Z0-9]|$)`, 'i').test(errors.seats));
    if (named) {
      out[`seat.${named}`] = errors.seats;
      delete out.seats;
    }
  }
  return { errors: out, refresh };
}
