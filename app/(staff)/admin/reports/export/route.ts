import { checkRange, csvFileName, dayLabel, REPORT_TABS, type ReportTab } from '@/lib/domain/reports';
import { rupeesCell, toCsv } from '@/lib/domain/csv';
import { currentUser } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { agentRanking, cancellationsReport, channelReport, occupancyReport, takingsReport, teamResponse } from '@/lib/server/reports';

/*
 * A report as CSV, for the admin only: anyone else (the team, signed out) gets a plain 404, so the
 * address gives nothing away. ?report=<tab>&from=YYYY-MM-DD&to=YYYY-MM-DD (India days, at most 366).
 * UTF-8 with a BOM, cells guarded against formulas (lib/domain/csv.ts). Never cached.
 */

const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
const iso = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 16).replace('T', ' ') : '');

async function build(report: ReportTab, range: { from: string; to: string }): Promise<{ header: string[]; rows: unknown[][] }> {
  switch (report) {
    case 'takings': {
      const r = await takingsReport(range);
      return {
        header: ['Section', 'Name or day', 'Bookings', 'Takings (Rs)', 'Refunds paid (Rs)', 'Net (Rs)'],
        rows: [
          ['Total', `${dayLabel(range.from)} to ${dayLabel(range.to)}`, r.totals.bookings, rupeesCell(r.totals.grossPaise), rupeesCell(r.totals.refundsPaise), rupeesCell(r.totals.netPaise)],
          ...r.byDay.map((d) => ['Day', d.day, '', rupeesCell(d.grossPaise), rupeesCell(d.refundsPaise), rupeesCell(d.grossPaise - d.refundsPaise)]),
          ...r.byRoute.map((x) => ['Route', x.name, x.bookings, rupeesCell(x.grossPaise), '', '']),
          ...r.byUpi.map((x) => ['UPI ID', x.vpa, x.bookings, rupeesCell(x.grossPaise), '', '']),
        ],
      };
    }
    case 'occupancy': {
      const r = await occupancyReport(range);
      return {
        header: ['Left (India time)', 'Route', 'Bus', 'Seats sold', 'Full (%)'],
        rows: r.byTrip.map((t) => [iso(t.departAt), t.routeName, t.busCode, t.seatsSold, t.percent]),
      };
    }
    case 'channels': {
      const rows = await channelReport(range);
      return {
        header: ['Sold by', 'Bookings', 'Via an agent', 'From an enquiry', 'Takings (Rs)'],
        rows: rows.map((r) => [r.channel, r.bookings, r.viaAgent, r.fromEnquiry, rupeesCell(r.grossPaise)]),
      };
    }
    case 'agents': {
      const rows = await agentRanking(range);
      return {
        header: ['Rank', 'Agent', 'City', 'Bookings', 'Takings (Rs)', 'Commission (Rs)', 'Cancelled'],
        rows: rows.map((r, i) => [i + 1, r.name, r.city, r.bookings, rupeesCell(r.grossPaise), rupeesCell(r.commissionPaise), r.cancelled]),
      };
    }
    case 'team': {
      const r = await teamResponse(range);
      return {
        header: ['Person', 'Answered', 'Median response (min)'],
        rows: [['Everyone', r.handled, r.medianMin ?? ''], ...r.byPerson.map((p) => [p.name, p.handled, p.medianMin ?? ''])],
      };
    }
    case 'cancellations': {
      const r = await cancellationsReport(range);
      return {
        header: ['Booking', 'Asked (India time)', 'Status', 'Tier (%)', 'Quoted (Rs)', 'Refund (Rs)', 'Refunded (India time)', 'Reason'],
        rows: r.items.map((i) => [i.code, iso(i.requestedAt), i.status, i.percent, rupeesCell(i.quotedPaise), rupeesCell(i.refundPaise), iso(i.refundedAt), i.reason ?? '']),
      };
    }
  }
}

export async function GET(request: Request) {
  const me = await currentUser();
  if (me?.role !== 'admin') return NOT_FOUND();
  const url = new URL(request.url);
  const report = url.searchParams.get('report') ?? '';
  if (!(REPORT_TABS as readonly string[]).includes(report)) return NOT_FOUND();
  const checked = checkRange({ from: url.searchParams.get('from'), to: url.searchParams.get('to') });
  if (!checked.ok) return new Response(checked.error, { status: 400, headers: { 'Cache-Control': 'private, no-store', 'Content-Type': 'text/plain; charset=utf-8' } });
  try {
    const { header, rows } = await build(report as ReportTab, checked.range);
    return new Response(toCsv(header, rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${csvFileName(report, checked.range)}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    logError('Building a report CSV failed', error);
    return new Response('Something went wrong', { status: 500, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
