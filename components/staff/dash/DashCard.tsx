import { ArrowRightIcon } from '@/components/icons';

/* One section of a home dashboard: a titled panel, an optional count or note on the right, the
   content, and at most one link to the page where the work is done. */

export default function DashCard({
  id,
  title,
  meta,
  link,
  children,
  className = '',
}: {
  id: string;
  title: string;
  meta?: React.ReactNode;
  link?: { href: string; label: string } | null;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`st-panel dsh-card ${className}`.trim()} aria-labelledby={id}>
      <div className="st-panel__head">
        <h2 className="st-panel__title" id={id}>
          {title}
        </h2>
        {meta ? <p className="st-panel__meta">{meta}</p> : null}
      </div>
      <div className="dsh-card__body">{children}</div>
      {link ? (
        <a className="dsh-card__more" href={link.href}>
          {link.label}
          <ArrowRightIcon />
        </a>
      ) : null}
    </section>
  );
}

/** A card for figures whose tables are still being built: says what will show, never a made-up number. */
export function PendingCard({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <DashCard id={id} title={title} meta="No data yet">
      <p className="dsh-pending">{children}</p>
    </DashCard>
  );
}
