import type { Metadata } from 'next';
import BookingPage from '@/components/staff/bookings/BookingPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Booking · Bus Radio ticket team' };

export default async function TeamBooking({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('team');
  const { id } = await params;
  return <BookingPage me={me} area="team" bookingId={id} />;
}
