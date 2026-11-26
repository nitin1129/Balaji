import { notFound } from 'next/navigation';
import type { SessionUser } from '@/lib/roles';
import { getBooking } from '@/lib/server/bookings';
import { cancellationForBooking, cancellationPreview } from '@/lib/server/cancellations';
import { sweepFirst } from '@/lib/server/sweep';
import BookingDetail from './BookingDetail';
import CancelSheet from './CancelSheet';
import '@/styles/staff/cancellations.css';

/* One booking's page for any area: run-out holds are made permanent first, so its status is true.
   A booking the person may not see (a conductor's other trips) is "not found". */

export default async function BookingPage({ me, area, bookingId }: { me: SessionUser; area: 'admin' | 'team' | 'conductor'; bookingId: string }) {
  const id = /^\d{1,15}$/.test(bookingId) ? Number(bookingId) : 0;
  if (!id) notFound();
  await sweepFirst();
  const booking = await getBooking(id, me);
  if (!booking) notFound();
  const now = new Date();
  const [row, preview] = await Promise.all([
    cancellationForBooking(booking.id, me),
    booking.status === 'confirmed' ? cancellationPreview(booking.id, me, now).catch(() => null) : Promise.resolve(null),
  ]);
  const cancel = (
    <CancelSheet bookingId={booking.id} base={`/${area}`} preview={preview} row={row} canRefund={me.role === 'admin' || me.role === 'team'} now={now.getTime()} />
  );
  return <BookingDetail booking={booking} area={area} cancel={cancel} />;
}
