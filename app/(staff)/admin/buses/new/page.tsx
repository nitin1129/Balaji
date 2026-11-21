import type { Metadata } from 'next';
import NewBusForm from '@/components/staff/buses/NewBusForm';
import PageHeader from '@/components/staff/PageHeader';
import { requireRole } from '@/lib/server/guard';
import { listBuses } from '@/lib/server/buses';

export const metadata: Metadata = { title: 'Add a bus · Bus Radio admin' };

/** The next number in the bus_101, bus_102... run, so the usual case needs no typing. */
function nextCode(codes: string[]): string {
  const numbers = codes.map((c) => /^bus_(\d{1,6})$/.exec(c)?.[1]).filter((n): n is string => Boolean(n)).map(Number);
  return `bus_${numbers.length ? Math.max(...numbers) + 1 : 101}`;
}

export default async function NewBusPage() {
  await requireRole('admin');
  const fleet = await listBuses();

  return (
    <div className="bx-page bx-page--form">
      <PageHeader
        title="Add a bus"
        description="Answer a few questions and the seat layout is drawn for you. Everything stays editable on the bus page."
      />
      <NewBusForm suggestedCode={nextCode(fleet.map((b) => b.code))} />
    </div>
  );
}
