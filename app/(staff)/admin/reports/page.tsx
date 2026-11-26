import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import { RangePicker, ReportTabs } from '@/components/staff/reports/RangePicker';
import { AgentsView, CancellationsView, ChannelsView, OccupancyView, TakingsView, TeamView } from '@/components/staff/reports/ReportViews';
import { REPORT_TABS, TAB_LABEL, readRange, type ReportTab } from '@/lib/domain/reports';
import { requireRole } from '@/lib/server/guard';
import { agentRanking, cancellationsReport, channelReport, occupancyReport, takingsReport, teamResponse } from '@/lib/server/reports';
import '@/styles/staff/dash.css';
import '@/styles/staff/reports.css';

export const metadata: Metadata = { title: 'Reports · Bus Radio admin' };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/* The admin's reports: a range of India days (a preset or custom, at most 366), one tab at a time,
   each with its figures, a chart, the full table and the CSV. */
export default async function ReportsPage({ searchParams }: Props) {
  await requireRole('admin');
  const sp = await searchParams;
  const now = new Date();
  const tabRaw = one(sp.tab);
  const tab: ReportTab = (REPORT_TABS as readonly string[]).includes(tabRaw ?? '') ? (tabRaw as ReportTab) : 'takings';
  const { range, preset, error } = readRange({ range: sp.range, from: sp.from, to: sp.to }, now);
  const csv = `/admin/reports/export?${new URLSearchParams({ report: tab, from: range.from, to: range.to })}`;

  let view: React.ReactNode;
  switch (tab) {
    case 'takings':
      view = <TakingsView r={await takingsReport(range)} />;
      break;
    case 'occupancy':
      view = <OccupancyView r={await occupancyReport(range, now)} />;
      break;
    case 'channels':
      view = <ChannelsView rows={await channelReport(range)} />;
      break;
    case 'agents':
      view = <AgentsView rows={await agentRanking(range)} />;
      break;
    case 'team':
      view = <TeamView r={await teamResponse(range)} />;
      break;
    case 'cancellations':
      view = <CancellationsView r={await cancellationsReport(range)} />;
      break;
  }

  return (
    <div className="sf-page rp-page">
      <PageHeader
        title="Reports"
        description="Takings, how full the buses ran, who sold, agents, the team’s response time and cancellations."
        actions={
          <a className="st-btn st-btn--secondary st-btn--md" href={csv} download>
            <span className="st-btn__label">Download CSV</span>
          </a>
        }
      />
      <RangePicker tab={tab} range={range} preset={preset} error={error} />
      <ReportTabs tab={tab} range={range} preset={preset} />
      <div className="rp-view" aria-label={TAB_LABEL[tab]}>
        {view}
      </div>
    </div>
  );
}
