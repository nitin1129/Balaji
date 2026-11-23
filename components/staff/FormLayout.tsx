import BackLink from './BackLink';

/* The one layout of every add, edit and view page in the staff area.

   FormLayout: the form's sections in a main column (about two thirds) and, beside it, a preview of
   the thing being made that follows what is typed, with a few tips; the aside stays in view while
   the form scrolls. Narrower than a laptop the columns stack and the preview becomes a compact card
   above the form (it holds nothing to press, so the reading and tab order stay the form's).

   FormSection: one card of the form, its title and a line on what it is for, then the fields on a
   12-column grid (Field's `span` pairs short fields on one row; phones take each field whole).

   ProfileHeader: the top of a view page. Photo or initials, the name, its kind and status, a few
   key facts, and the page's actions on the right. */

export function FormLayout({
  aside,
  asideLabel = 'Preview',
  children,
  className,
}: {
  aside?: React.ReactNode;
  /** What the aside is, for screen readers. */
  asideLabel?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`fp${className ? ` ${className}` : ''}`}>
      <div className={`fp__cols${aside ? '' : ' fp__cols--single'}`}>
        <div className="fp__main">{children}</div>
        {aside ? (
          <aside className="fp__aside" aria-label={asideLabel}>
            {aside}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

export function FormSection({
  id,
  title,
  description,
  actions,
  children,
  className,
  headingTabIndex,
  reveal = false,
}: {
  /** The heading's id (the section is labelled by it) and the base of the section's own id. */
  id: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Something for the section as a whole, on the right of its title. */
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** -1 when a script moves focus to the heading (a list's problem points at it). */
  headingTabIndex?: number;
  /** It appears after an earlier choice: it settles in once (not with reduced motion). */
  reveal?: boolean;
}) {
  return (
    <section className={`fp-sec${className ? ` ${className}` : ''}`} aria-labelledby={id} id={`${id}-sec`} data-reveal={reveal || undefined}>
      <div className="fp-sec__head">
        <div className="fp-sec__text">
          <h2 className="fp-sec__title" id={id} tabIndex={headingTabIndex}>
            {title}
          </h2>
          {description ? <p className="fp-sec__desc">{description}</p> : null}
        </div>
        {actions ? <div className="fp-sec__actions">{actions}</div> : null}
      </div>
      <div className="fp-grid">{children}</div>
    </section>
  );
}

/** A card in the aside: a small title, then whatever it shows. */
export function AsideCard({ title, meta, children, className }: { title: string; meta?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`pv${className ? ` ${className}` : ''}`}>
      <div className="pv__head">
        <h2 className="pv__title">{title}</h2>
        {meta ? <span className="pv__meta">{meta}</span> : null}
      </div>
      <div className="pv__body">{children}</div>
    </section>
  );
}

/** Short tips under the preview: the few things people get wrong on this form. Hidden on phones. */
export function Tips({ items }: { items: React.ReactNode[] }) {
  return (
    <section className="pv-tips" aria-label="Tips">
      <ul>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

export type Fact = { label: string; value: React.ReactNode };

export function ProfileHeader({
  title,
  media,
  badges,
  facts = [],
  actions,
}: {
  title: string;
  /** The photo, the initials or an icon tile before the name. */
  media?: React.ReactNode;
  /** Its kind and status, under the name. */
  badges?: React.ReactNode;
  /** Two to four key facts, label over value. */
  facts?: Fact[];
  actions?: React.ReactNode;
}) {
  return (
    <header className="st-page-head pf-head">
      <div className="pf-head__main">
        <BackLink />
        <div className="pf-head__id">
          {media ? <div className="pf-head__media">{media}</div> : null}
          <div className="pf-head__name">
            <h1 className="st-page-head__title">{title}</h1>
            {badges ? <div className="pf-head__badges">{badges}</div> : null}
          </div>
        </div>
        {facts.length > 0 ? (
          <dl className="pf-facts">
            {facts.map((f) => (
              <div className="pf-facts__item" key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      {actions ? <div className="st-page-head__actions pf-head__actions">{actions}</div> : null}
    </header>
  );
}

/** A square tile with an icon, as a profile header's media when there is no photo (a route). */
export function IconTile({ children }: { children: React.ReactNode }) {
  return (
    <span className="pf-tile" aria-hidden="true">
      {children}
    </span>
  );
}

/** The loading shape of a form page: header, two section cards and the aside; a profile's: its
    livery band, the figure stubs and the two columns of cards. */
export function FormPageSkeleton({ profile = false }: { profile?: boolean }) {
  if (profile) {
    return (
      <div className="pf-page" aria-busy="true">
        <p className="sr-only" role="status">
          Loading
        </p>
        <div className="pf-hero" aria-hidden="true">
          <div className="pf-hero__band">
            <span className="st-skel" style={{ width: 90, height: 14 }} />
            <div className="pf-hero__id">
              <span className="st-skel" style={{ width: 96, height: 96, borderRadius: 10 }} />
              <div className="pf-hero__name">
                <span className="st-skel" style={{ width: 'min(260px, 60%)', height: 30 }} />
                <span className="st-skel" style={{ width: 160, height: 20 }} />
              </div>
            </div>
            <span className="pf-hero__stripe" />
          </div>
          <div className="pf-stats">
            {[0, 1, 2].map((n) => (
              <span className="st-skel" key={n} style={{ height: 64, borderRadius: 8 }} />
            ))}
          </div>
        </div>
        <div className="pf-body" aria-hidden="true">
          <div className="pf-col">
            {[0, 1].map((n) => (
              <div className="ic" key={n} style={{ padding: 20, gap: 16 }}>
                <span className="st-skel" style={{ width: 160, height: 18 }} />
                <span className="st-skel" style={{ width: '100%', height: 64 }} />
              </div>
            ))}
          </div>
          <div className="pf-side">
            <div className="ic" style={{ padding: 20, gap: 16 }}>
              <span className="st-skel" style={{ width: 140, height: 18 }} />
              <span className="st-skel" style={{ width: '100%', height: 120 }} />
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading
      </p>
      <div className="st-page-head" aria-hidden="true">
        <div className="pf-skel-head">
          <span className="st-skel" style={{ width: 90, height: 14 }} />
          <div className="pf-skel-id">
            {profile ? <span className="st-skel" style={{ width: 56, height: 56, borderRadius: 12 }} /> : null}
            <span className="st-skel" style={{ width: 240, height: 26 }} />
          </div>
          <span className="st-skel" style={{ width: 'min(420px, 80%)', height: 14 }} />
        </div>
      </div>
      <div className="fp" aria-hidden="true">
        <div className="fp__cols">
          <div className="fp__main">
            {[0, 1].map((n) => (
              <div className="fp-sec" key={n}>
                <span className="st-skel" style={{ width: 140, height: 18 }} />
                <div className="fp-grid">
                  <span className="st-skel fp-skel-field" />
                  <span className="st-skel fp-skel-field" data-span="6" />
                  <span className="st-skel fp-skel-field" data-span="6" />
                </div>
              </div>
            ))}
          </div>
          <div className="fp__aside">
            <div className="pv">
              <div className="pv__body">
                <span className="st-skel" style={{ width: '100%', height: 160 }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
