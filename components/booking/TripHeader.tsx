/** The trip at a glance, on the night band: the route as the heading, the bus, then the two times. */
export type TripHeading = {
  fromCity: string;
  toCity: string;
  /** "Wed, 25 Nov": the day the customer boards. */
  day: string;
  depart: string;
  arrive: string;
  /** "Thu, 26 Nov" when the bus arrives on a later day. */
  arriveDay: string | null;
  nextDay: number;
  duration: string;
  fromPoint: string;
  toPoint: string;
  busName: string;
  typeLine: string;
  departIso: string;
  arriveIso: string;
};

export default function TripHeader({ h }: { h: TripHeading }) {
  return (
    <div className="bk-th">
      <div className="bk-th__id">
        <h1 className="bk-th__route">
          {h.fromCity} <span aria-hidden="true">→</span>
          <span className="sr-only"> to </span> {h.toCity}
        </h1>
        <p className="bk-th__bus">
          <span className="bk-th__name">{h.busName}</span>
          <span className="bk-th__type">{h.typeLine}</span>
        </p>
      </div>

      <div className="bk-th__times">
        <p className="bk-th__end">
          <span className="bk-th__k">Leaves {h.day}</span>
          <time className="bk-th__clock" dateTime={h.departIso}>
            {h.depart}
          </time>
          <span className="bk-th__point">{h.fromPoint}</span>
        </p>
        <p className="bk-th__span">
          <span className="sr-only">Takes </span>
          <span className="bk-th__dur">{h.duration}</span>
        </p>
        <p className="bk-th__end bk-th__end--to">
          <span className="bk-th__k">Reaches {h.arriveDay ?? h.day}</span>
          <time className="bk-th__clock" dateTime={h.arriveIso}>
            {h.arrive}
            {h.nextDay > 0 ? (
              <span className="bk-th__plus" aria-hidden="true">
                +{h.nextDay}
              </span>
            ) : null}
          </time>
          <span className="bk-th__point">{h.toPoint}</span>
        </p>
      </div>
    </div>
  );
}
