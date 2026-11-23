import BackLink from './BackLink';

/* The top of every staff page: the back arrow (one step up, from the address), the title (the
   page's only h1), one line on what it is for, and the page's actions on the right (the primary
   one last). `media` sits before the title (a crew member's photo). On phones the actions wrap below. */

export default function PageHeader({
  title,
  description,
  actions,
  media,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  media?: React.ReactNode;
}) {
  const text = (
    <>
      <h1 className="st-page-head__title">{title}</h1>
      {description ? <p className="st-page-head__desc">{description}</p> : null}
    </>
  );
  return (
    <header className="st-page-head">
      <div className="st-page-head__text">
        <BackLink />
        {media ? (
          <div className="st-page-head__id">
            {media}
            <div className="st-page-head__name">{text}</div>
          </div>
        ) : (
          text
        )}
      </div>
      {actions ? <div className="st-page-head__actions">{actions}</div> : null}
    </header>
  );
}
