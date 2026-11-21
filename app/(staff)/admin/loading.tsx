/** While an /admin page loads: the shape of the overview in skeleton blocks, inside the shell. */
export default function AdminLoading() {
  return (
    <div className="ov" aria-busy="true">
      <p className="sr-only" role="status">
        Loading
      </p>
      <div className="st-page-head">
        <div className="st-page-head__text">
          <span className="st-skel" style={{ width: 160, height: 30 }} />
          <span className="st-skel" style={{ width: 'min(420px, 80vw)', height: 18, marginTop: 10 }} />
        </div>
      </div>
      <div className="st-skel ov-skel-block" style={{ height: 196 }} />
      <div className="ov-figs" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="ov-fig" key={i}>
            <span className="st-skel" style={{ width: '60%', height: 14 }} />
            <span className="st-skel" style={{ width: 56, height: 30, marginTop: 8 }} />
            <span className="st-skel" style={{ width: '80%', height: 14, marginTop: 8 }} />
          </div>
        ))}
      </div>
      <div className="ov-grid" aria-hidden="true">
        <div className="ov-grid__main">
          <div className="st-skel ov-skel-block" style={{ height: 220 }} />
          <div className="st-skel ov-skel-block" style={{ height: 180 }} />
        </div>
        <div className="st-skel ov-skel-block" style={{ height: 320 }} />
      </div>
    </div>
  );
}
