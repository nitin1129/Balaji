/* The top of every staff page: the title (the page's only h1), one line on what it is for, and
   the page's actions on the right (the primary one last). On phones the actions wrap below. */

export default function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="st-page-head">
      <div className="st-page-head__text">
        <h1 className="st-page-head__title">{title}</h1>
        {description ? <p className="st-page-head__desc">{description}</p> : null}
      </div>
      {actions ? <div className="st-page-head__actions">{actions}</div> : null}
    </header>
  );
}
