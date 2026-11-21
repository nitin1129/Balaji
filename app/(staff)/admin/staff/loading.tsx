/** While a staff page loads: a page header and a list of people in skeleton blocks. */
export default function StaffLoading() {
  return (
    <div className="sf-page" aria-busy="true">
      <p className="sr-only" role="status">
        Loading
      </p>
      <div className="st-page-head">
        <div className="st-page-head__text">
          <span className="st-skel" style={{ width: 140, height: 30 }} />
          <span className="st-skel" style={{ width: 'min(440px, 80vw)', height: 18, marginTop: 10 }} />
        </div>
      </div>
      <div className="st-panel sf-skel-list" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div className="sf-skel-row" key={i}>
            <span className="st-skel" style={{ width: 32, height: 32, borderRadius: '50%' }} />
            <span className="st-skel" style={{ width: '28%', height: 16 }} />
            <span className="st-skel" style={{ width: '18%', height: 16 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
