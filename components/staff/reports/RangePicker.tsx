import { PRESETS, PRESET_LABEL, REPORT_TABS, TAB_LABEL, rangeLabel, type Preset, type Range, type ReportTab } from '@/lib/domain/reports';

/* The reports' controls, plain links and a GET form (no script needed): the presets, a custom range
   in India days (at most 366), and the tabs. Each keeps the other's choice in the address. */

const qs = (o: Record<string, string>) => `?${new URLSearchParams(o)}`;

export function RangePicker({ tab, range, preset, error }: { tab: ReportTab; range: Range; preset: Preset | null; error: string | null }) {
  return (
    <div className="rp-range">
      <nav className="rp-presets" aria-label="Date range">
        {PRESETS.map((p) => (
          <a key={p} className="rp-chip" href={qs({ tab, range: p })} aria-current={preset === p ? 'true' : undefined}>
            {PRESET_LABEL[p]}
          </a>
        ))}
      </nav>
      <form className="rp-custom" method="get" action="/admin/reports">
        <input type="hidden" name="tab" value={tab} />
        <label className="rp-custom__field">
          <span>From</span>
          <input className="st-input" type="date" name="from" defaultValue={range.from} required />
        </label>
        <label className="rp-custom__field">
          <span>To</span>
          <input className="st-input" type="date" name="to" defaultValue={range.to} required />
        </label>
        <button type="submit" className="st-btn st-btn--secondary st-btn--md">
          <span className="st-btn__label">Show</span>
        </button>
      </form>
      <p className="rp-range__now" role={error ? 'alert' : undefined}>
        {error ? `${error} Showing ${rangeLabel(range)}.` : `India days, ${rangeLabel(range)}.`}
      </p>
    </div>
  );
}

export function ReportTabs({ tab, range, preset }: { tab: ReportTab; range: Range; preset: Preset | null }) {
  const keep: Record<string, string> = preset ? { range: preset } : { from: range.from, to: range.to };
  return (
    <nav className="rp-tabs" aria-label="Reports">
      {REPORT_TABS.map((t) => (
        <a key={t} className="rp-tab" href={qs({ tab: t, ...keep })} aria-current={t === tab ? 'page' : undefined}>
          {TAB_LABEL[t]}
        </a>
      ))}
    </nav>
  );
}
