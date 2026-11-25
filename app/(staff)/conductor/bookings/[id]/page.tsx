import type { Metadata } from 'next';
import BookingPage from '@/components/staff/bookings/BookingPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Booking · Bus Radio conductor' };

export default async function ConductorBooking({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('conductor');
  const { id } = await params;
  return <BookingPage me={me} area="conductor" bookingId={id} />;
}
