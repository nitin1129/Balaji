import type { Metadata } from 'next';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { ActivityIcon } from '@/components/icons';
import { isDayKey } from '@/lib/domain/reports';
import { formatIstDateTime } from '@/lib/format';
import { ROLE_LABEL, type Role } from '@/lib/roles';
import { ACTION_GROUPS, activityPeople, listActivity } from '@/lib/server/activity-log';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/reports.css';

export const metadata: Metadata = { title: 'Activity · Bus Radio admin' };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/* Everything done in Bus Radio, who did it and when: bookings, cancellations, seat overrides, fares,
   UPI changes, approvals. Filter by person, kind and India days; 50 a page, newest first. */
export default async function ActivityPage({ searchParams }: Props) {
  await requireRole('admin');
  const sp = await searchParams;
  const person = /^\d{1,12}$/.test(one(sp.person)) ? Number(one(sp.person)) : undefined;
  const action = one(sp.kind) || undefined;
  const from = isDayKey(one(sp.from)) ? one(sp.from) : undefined;
  const to = isDayKey(one(sp.to)) ? one(sp.to) : undefined;
  const page = /^\d{1,4}$/.test(one(sp.page)) ? Math.max(1, Number(one(sp.page))) : 1;
  const [{ items, more }, people] = await Promise.all([listActivity({ userId: person, action, from, to, page }), activityPeople()]);
  const now = new Date();
  const filtered = Boolean(person || action || from || to);
  const pageHref = (p: number) => {
    const q = new URLSearchParams();
    if (person) q.set('person', String(person));
    if (action) q.set('kind', action);
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    if (p > 1) q.set('page', String(p));
    const s = q.toString();
    return `/admin/activity${s ? `?${s}` : ''}`;
  };

  return (
    <div className="sf-page al-page">
      <PageHeader title="Activity" description="Who did what, and when: bookings, cancellations, seat requests, fares, settings and staff changes." />
      <form className="al-filters" method="get" action="/admin/activity">
        <label className="al-filters__field al-filters__field--wide">
          <span>Person</span>
          <select className="st-select" name="person" defaultValue={person ? String(person) : ''}>
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({ROLE_LABEL[p.role as Role] ?? p.role})
              </option>
            ))}
          </select>
        </label>
        <label className="al-filters__field al-filters__field--wide">
          <span>Kind</span>
          <select className="st-select" name="kind" defaultValue={action ?? ''}>
            <option value="">Everything</option>
            {ACTION_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.actions.map((a) => (
                  <option key={a.action} value={a.action}>
                    {a.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="al-filters__field">
          <span>From</span>
          <input className="st-input" type="date" name="from" defaultValue={from ?? ''} />
        </label>
        <label className="al-filters__field">
          <span>To</span>
          <input className="st-input" type="date" name="to" defaultValue={to ?? ''} />
        </label>
        <div className="al-filters__acts">
          <button type="submit" className="st-btn st-btn--secondary st-btn--md">
            <span className="st-btn__label">Show</span>
          </button>
          {filtered ? (
            <a className="st-btn st-btn--ghost st-btn--md" href="/admin/activity">
              <span className="st-btn__label">Clear</span>
            </a>
          ) : null}
        </div>
      </form>

      <section className="st-panel" aria-label="Activity, newest first">
        {items.length ? (
          <>
            <ol className="al-list">
              {items.map((i) => (
                <li key={i.id} className="al-item">
                  <p className="al-item__text">
                    <span className="al-item__who">{i.who}</span>{' '}
                    {i.bookingId ? <a href={`/admin/bookings/${i.bookingId}`}>{i.text}</a> : i.text}
                  </p>
                  <time className="al-item__at" dateTime={new Date(i.at).toISOString()}>
                    {formatIstDateTime(new Date(i.at), now)}
                  </time>
                </li>
              ))}
            </ol>
            {page > 1 || more ? (
              <nav className="al-pager" aria-label="Pages">
                {page > 1 ? (
                  <a className="st-btn st-btn--secondary st-btn--sm" href={pageHref(page - 1)}>
                    <span className="st-btn__label">Newer</span>
                  </a>
                ) : (
                  <span />
                )}
                {more ? (
                  <a className="st-btn st-btn--secondary st-btn--sm" href={pageHref(page + 1)}>
                    <span className="st-btn__label">Older</span>
                  </a>
                ) : null}
              </nav>
            ) : null}
          </>
        ) : (
          <EmptyState icon={ActivityIcon} title={filtered ? 'Nothing matches these filters' : 'Nothing logged yet'}>
            {filtered ? 'Try another person, kind or a wider range of days.' : 'Every booking, cancellation and change made by staff shows here as it happens.'}
          </EmptyState>
        )}
      </section>
    </div>
  );
}
