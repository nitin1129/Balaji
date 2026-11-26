import type { SessionUser } from '@/lib/roles';
import { getSettings } from '@/lib/server/settings';
import { listUpiIds, upiEditors } from '@/lib/server/upi';
import PageHeader from '../PageHeader';
import MoneyTabs from '../pay/MoneyTabs';
import UpiList from './UpiList';
import '@/styles/staff/payments.css';

/* The UPI IDs page for the admin (/admin/upi) and for a team member or conductor with "may edit UPI
   IDs" (/team/upi, /conductor/upi: the pages check the grant before rendering this). */

export default async function UpiPage({ me }: { me: SessionUser }) {
  const admin = me.role === 'admin';
  const [rows, settings, editors] = await Promise.all([listUpiIds(), getSettings(), admin ? upiEditors() : Promise.resolve(null)]);
  return (
    <div className="sf-page py-page">
      <PageHeader
        title="UPI IDs"
        description={admin ? 'Where customers pay. Lock an ID so only you can change it.' : 'Where customers pay. Locked IDs can only be changed by the admin.'}
      />
      {admin ? <MoneyTabs current="/admin/upi" /> : null}
      <UpiList rows={rows} admin={admin} rotation={settings.upiRotation} editors={editors} />
    </div>
  );
}
