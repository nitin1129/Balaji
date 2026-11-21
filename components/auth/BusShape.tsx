/** The Bus Radio bus side-on, facing right: cream body, red skirt, dark glass, two wheels.
 *  Drawn in a 128 x 64 box with the wheels' bottom on y = 64. Colours come from CSS classes. */
export default function BusShape() {
  return (
    <>
      {/* body: a boxy line bus, slightly rounded, with a raked windscreen */}
      <path className="art-bus__body" d="M10 4 H112 Q122 4 124 14 L127 30 V50 Q127 56 121 56 H7 Q2 56 2 50 V12 Q2 4 10 4 Z" />
      {/* red skirt and swoosh */}
      <path className="art-bus__band" d="M2 36 H127 V50 Q127 56 121 56 H7 Q2 56 2 50 Z" />
      <path className="art-bus__band" d="M2 31 H86 Q96 31 102 27 H124 L125 31 Q110 33 98 34 H2 Z" opacity="0.85" />
      {/* windows and windscreen */}
      <rect className="art-bus__glass" x="10" y="10" width="18" height="14" rx="2.5" />
      <rect className="art-bus__glass" x="32" y="10" width="18" height="14" rx="2.5" />
      <rect className="art-bus__glass" x="54" y="10" width="18" height="14" rx="2.5" />
      <rect className="art-bus__glass" x="76" y="10" width="14" height="14" rx="2.5" />
      <rect className="art-bus__glass" x="94" y="10" width="10" height="38" rx="2" />
      <path className="art-bus__glass" d="M108 10 H114 Q118 10 119 14 L121 25 H108 Z" />
      {/* headlamp */}
      <rect className="art-bus__lamp" x="123" y="40" width="4" height="6" rx="1" />
      {/* wheels */}
      <circle className="art-bus__wheel" cx="26" cy="55" r="9" />
      <circle className="art-bus__hub" cx="26" cy="55" r="3.5" />
      <circle className="art-bus__wheel" cx="104" cy="55" r="9" />
      <circle className="art-bus__hub" cx="104" cy="55" r="3.5" />
    </>
  );
}
