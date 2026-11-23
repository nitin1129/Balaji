/** While a bus's plan loads: the header, the week strip and the two cards in skeleton blocks. */
export default function PlanLoading() {
  return (
    <div className="sf-page pl-page" aria-busy="true">
      <p className="sr-only" role="status">
        Loading
      </p>
      <div className="st-page-head" aria-hidden="true">
        <div className="st-page-head__text">
          <span className="st-skel" style={{ width: 90, height: 14 }} />
          <span className="st-skel" style={{ width: 200, height: 28, marginTop: 10 }} />
          <span className="st-skel" style={{ width: 'min(360px, 80vw)', height: 16, marginTop: 10 }} />
        </div>
      </div>
      <div className="pl-week" aria-hidden="true">
        <ol className="pl-week__days">
          {Array.from({ length: 7 }, (_, i) => (
            <li key={i}>
              <span className="st-skel pl-skel-day" />
            </li>
          ))}
        </ol>
      </div>
      <div className="pl-layout" aria-hidden="true">
        <div className="st-panel">
          <span className="st-skel" style={{ display: 'block', margin: 20, height: 260 }} />
        </div>
        <div className="st-panel">
          <span className="st-skel" style={{ display: 'block', margin: 20, height: 200 }} />
        </div>
      </div>
    </div>
  );
}
