import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import FaresTabs from '@/components/staff/fares/FaresTabs';
import SurchargeManager from '@/components/staff/fares/SurchargeManager';
import { requireRole } from '@/lib/server/guard';
import { busChoices, listSurcharges } from '@/lib/server/fares';
import { listRoutes } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Surcharges · Bus Radio admin' };

/** Surcharges: an extra percent on festival dates or weekdays, on every route and bus or on one. */
export default async function SurchargesPage() {
  await requireRole('admin');
  const [rules, routes, buses] = await Promise.all([listSurcharges(), listRoutes(), busChoices()]);

  return (
    <div className="sf-page fr-page">
      <PageHeader title="Fares & surcharges" description="What each part of a route costs, per seat class, and the extra percent on busy days." />
      <FaresTabs current="surcharges" surcharges={rules.length} />
      <SurchargeManager initial={rules} routes={routes.map((r) => ({ id: r.id, name: r.name }))} buses={buses} />
    </div>
  );
}
