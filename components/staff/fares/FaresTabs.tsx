/* Fares and surcharges are one sidebar item with two pages: these tabs move between them. */

export default function FaresTabs({ current, surcharges }: { current: 'fares' | 'surcharges'; surcharges: number }) {
  return (
    <nav className="sf-chips fr-tabs" aria-label="Fares and surcharges">
      <a className="sf-chip" href="/admin/fares" aria-current={current === 'fares' ? 'page' : undefined}>
        Fares
      </a>
      <a className="sf-chip" href="/admin/surcharges" aria-current={current === 'surcharges' ? 'page' : undefined}>
        Surcharges
        <span className="sf-chip__count">{surcharges}</span>
      </a>
    </nav>
  );
}
