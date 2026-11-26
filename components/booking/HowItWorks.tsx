import { EnquiryIcon, SearchIcon, SeatIcon, TicketIcon } from './icons';

const STEPS = [
  {
    Icon: SearchIcon,
    title: 'Find your bus',
    text: 'Search your route, or pick from today’s and tomorrow’s buses below.',
  },
  {
    Icon: SeatIcon,
    title: 'Choose seats you would like',
    text: 'Your pick is a preference: our team or the conductor confirms the final seat numbers.',
  },
  {
    Icon: EnquiryIcon,
    title: 'Send an enquiry',
    text: 'An agent near your stop or our ticket team calls you, checks seats with the bus and holds them.',
  },
  {
    Icon: TicketIcon,
    title: 'Pay by UPI, get your ticket',
    text: 'Pay from the link we send. Your ticket opens on your phone, ready to show when you board.',
  },
] as const;

/** The four steps from search to ticket, as stops along one route line. */
export default function HowItWorks() {
  return (
    <section className="bk-how" aria-labelledby="bk-how-title">
      <h2 className="bk-h2" id="bk-how-title">
        How booking works
      </h2>
      <ol className="bk-steps">
        {STEPS.map(({ Icon, title, text }, i) => (
          <li className="bk-step" key={title}>
            <span className="bk-step__stop" aria-hidden="true">
              <Icon />
            </span>
            <h3 className="bk-step__title">
              <span className="bk-step__n">
                {i + 1}
                <span className="sr-only">. </span>
              </span>
              {title}
            </h3>
            <p className="bk-step__text">{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
