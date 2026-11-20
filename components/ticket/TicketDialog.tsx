/** The share ticket: a picture of an old purple-ink bus ticket, sent along with the site's link. */
export default function TicketDialog() {
  return (
    <dialog className="ticket" id="ticket" aria-labelledby="ticket-title">
      <h2 className="ticket__lead" id="ticket-title">Your ticket</h2>
      <canvas className="ticket__paper" id="ticket-canvas" width={640} height={1120} />
      <div className="ticket__actions">
        <a className="btn btn--wa" id="ticket-wa" href="#" target="_blank" rel="noopener">Send on WhatsApp</a>
        <button className="btn" id="ticket-share" type="button">Share</button>
        <button className="btn btn--quiet" id="ticket-save" type="button">Save picture</button>
      </div>
      <button className="ticket__close" id="ticket-close" type="button" aria-label="Close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
    </dialog>
  );
}
