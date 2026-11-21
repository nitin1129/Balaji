import { EnquiryIcon, SearchIcon, SeatIcon, TicketIcon } from './icons';

const STEPS = [
  {
    Icon: SearchIcon,
    title: 'Search your bus',
    text: 'Say where you board, where you get off and the day you travel.',
  },
  {
    Icon: SeatIcon,
    title: 'Pick seats',
    text: 'See which sleepers and seats are free, with the fare for each.',
  },
  {
    Icon: EnquiryIcon,
    title: 'Send an enquiry',
    text: 'An agent checks your seats with the bus conductor and holds them for you.',
  },
  {
    Icon: TicketIcon,
    title: 'Get your ticket',
    text: 'Pay by UPI from the QR we send. Your ticket opens on your phone.',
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
