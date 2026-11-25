import { notFound } from 'next/navigation';
import type { SessionUser } from '@/lib/roles';
import { getBooking } from '@/lib/server/bookings';
import { sweepFirst } from '@/lib/server/sweep';
import BookingDetail from './BookingDetail';

/* One booking's page for any area: run-out holds are made permanent first, so its status is true.
   A booking the person may not see (a conductor's other trips) is "not found". */

export default async function BookingPage({ me, area, bookingId }: { me: SessionUser; area: 'admin' | 'team' | 'conductor'; bookingId: string }) {
  const id = /^\d{1,15}$/.test(bookingId) ? Number(bookingId) : 0;
  if (!id) notFound();
  await sweepFirst();
  const booking = await getBooking(id, me);
  if (!booking) notFound();
  return <BookingDetail booking={booking} area={area} />;
}
