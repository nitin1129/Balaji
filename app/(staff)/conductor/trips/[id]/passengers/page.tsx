import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PassengerList from '@/components/staff/conductor/PassengerList';
import { requireRole } from '@/lib/server/guard';
import { passengerList } from '@/lib/server/passengers';

export const metadata: Metadata = { title: 'Passengers · Bus Radio conductor' };

/** A trip's passenger list. A trip this person may not see is "not found". */
export default async function ConductorPassengersPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('conductor');
  const { id } = await params;
  const tripId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const list = tripId ? await passengerList(tripId, me) : null;
  if (!list) notFound();
  return <PassengerList list={list} deskHref={`/conductor/trips/${tripId}`} offline />;
}
