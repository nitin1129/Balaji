import { redirect } from 'next/navigation';
import { CloseIcon } from '@/components/icons';
import { tierLines } from '@/lib/domain/refunds';
import type { SessionUser } from '@/lib/roles';
import { CANCELLATIONS_PAGE, listCancellations } from '@/lib/server/cancellations';
import { getSettings } from '@/lib/server/settings';
import Button from '../Button';
import EmptyState from '../EmptyState';
import PageHeader from '../PageHeader';
import CancellationFilters from './CancellationFilters';
import CancellationList from './CancellationList';
import { CX_TABS, cxDetailHref, cxFrom, cxHref, cxQuery, type CxTab } from './href';
import '@/styles/staff/cancellations.css';

/* The Cancellations list for admin and the ticket team: a tab per stage with its count, search and
   travel day in the address, 50 a page. Each row opens the cancellation's own page, where it is
   decided and the refund recorded. */

export type CancellationsSearch = Record<'q' | 'date' | 'tab' | 'page', string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');

const EMPTY: Record<CxTab, { title: string; text: string }> = {
  requested: { title: 'Nothing to decide', text: 'Requests from customers, agents and staff land here first.' },
  approved: { title: 'No refund to pay', text: 'Approved cancellations wait here until the refund is paid by UPI.' },
  done: { title: 'Nothing finished yet', text: 'Refunded and declined cancellations show here, newest first.' },
  all: { title: 'No cancellations yet', text: 'A ticket cancelled from its page or by its customer shows here.' },
};

export default async function CancellationsPage({ me, base, search }: { me: SessionUser; base: string; search: Partial<CancellationsSearch> }) {
  const { filter, page } = cxFrom((k) => one(search[k as keyof CancellationsSearch]));
  const [{ rows, total, counts }, rules] = await Promise.all([
    listCancellations({ tab: filter.tab, q: filter.q || undefined, istDate: filter.date || undefined, page }, me),
    getSettings(),
  ]);
  const pages = Math.max(1, Math.ceil(total / CANCELLATIONS_PAGE));
  if (page > pages) redirect(cxHref(base, filter, pages));
  const searching = Boolean(filter.q || filter.date);
  const first = (page - 1) * CANCELLATIONS_PAGE + 1;
  const listQuery = cxQuery(filter, page);
  const tabLabel = CX_TABS.find((t) => t.id === filter.tab)!.label;

  return (
    <div className="sf-page cx-page">
      <PageHeader title="Cancellations" description="Open one to approve or decline it, then record the refund once it is paid back by UPI." />
      <div className="cx-tiers">
        <p className="cx-tiers__label">Refund tiers</p>
        <ul className="cx-tiers__list">
          {tierLines(rules.cancellationTiers).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <div>
        <CancellationFilters base={base} filter={filter} counts={counts} />
        <section className="st-panel bl-panel" aria-labelledby="cl-title">
          <div className="st-panel__head">
            <h2 className="st-panel__title" id="cl-title">
              {tabLabel}
              {searching ? ', matching' : ''}
            </h2>
            <p className="st-panel__meta" role="status">
              {total === 0 ? 'None' : total <= CANCELLATIONS_PAGE ? `${total} ${total === 1 ? 'cancellation' : 'cancellations'}` : `${first} to ${first + rows.length - 1} of ${total}`}
            </p>
          </div>
          <CancellationList
            rows={rows}
            hrefOf={(id) => cxDetailHref(base, id, listQuery)}
            empty={
              <EmptyState
                compact
                icon={CloseIcon}
                title={searching ? 'None match' : EMPTY[filter.tab].title}
                action={searching ? <Button href={cxHref(base, { tab: filter.tab })}>Clear the search</Button> : filter.tab !== 'all' && counts.all > 0 ? <Button href={cxHref(base, { tab: 'all' })}>Show all</Button> : null}
              >
                {searching ? 'Try another code, phone or day.' : EMPTY[filter.tab].text}
              </EmptyState>
            }
          />
          {pages > 1 ? (
            <nav className="bl-pages" aria-label="Pages">
              {page > 1 ? (
                <Button size="sm" href={cxHref(base, filter, page - 1)}>
                  Previous
                </Button>
              ) : (
                <span />
              )}
              <span className="bl-pages__at">
                Page {page} of {pages}
              </span>
              {page < pages ? (
                <Button size="sm" href={cxHref(base, filter, page + 1)}>
                  Next
                </Button>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      </div>
    </div>
  );
}
