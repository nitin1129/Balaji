/* The admin's money pages under "UPI & payments": one item in the sidebar, three tabs here. */

const TABS = [
  { href: '/admin/upi', label: 'UPI IDs' },
  { href: '/admin/payments', label: 'Payments to check' },
  { href: '/admin/payments/payouts', label: 'Agent commission' },
] as const;

export default function MoneyTabs({ current }: { current: (typeof TABS)[number]['href'] }) {
  return (
    <nav className="py-tabs-nav" aria-label="UPI and payments">
      <ul className="py-tabs">
        {TABS.map((t) => (
          <li key={t.href}>
            <a href={t.href} aria-current={t.href === current ? 'page' : undefined}>
              {t.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
