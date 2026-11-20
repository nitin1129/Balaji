import type React from 'react';

/** The cream-and-red line bus, side on. Drawn by tools/make-bus.mjs; the scene engine animates its
 *  wheels, body, luggage, garland and exhaust, and fills its seats as passengers come aboard. */
export default function Bus() {
  return (
    <div className="bus" id="bus" title="Tap the bus to sound the horn">
      <svg className="bus__art" viewBox="0 0 1000 330">
            <defs>
              <linearGradient id="beam" x1="0" x2="1">
                <stop offset="0" stopColor="#ffe7a8" stopOpacity=".55" />
                <stop offset="1" stopColor="#ffe7a8" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fffaf0" stopOpacity=".55" />
                <stop offset=".1" stopColor="#fffaf0" stopOpacity=".12" />
                <stop offset=".24" stopColor="#fffaf0" stopOpacity="0" />
                <stop offset=".62" stopColor="#2a1a10" stopOpacity="0" />
                <stop offset="1" stopColor="#2a1a10" stopOpacity=".36" />
              </linearGradient>
              <linearGradient id="wintop" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#0d1218" stopOpacity=".55" /><stop offset="1" stopColor="#0d1218" stopOpacity="0" />
              </linearGradient>
              <radialGradient id="hubcap" cx=".35" cy=".3" r=".8">
                <stop offset="0" stopColor="#ffffff" /><stop offset=".5" stopColor="#c9c4ba" /><stop offset="1" stopColor="#77726a" />
              </radialGradient>
              <linearGradient id="tank" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#6f6a62" /><stop offset=".4" stopColor="#4a463f" /><stop offset="1" stopColor="#26231f" />
              </linearGradient>
              <linearGradient id="glint" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity="0" />
                <stop offset=".45" stopColor="#fff" stopOpacity=".18" />
                <stop offset=".55" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="chrome" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#f4f1ea" /><stop offset=".5" stopColor="#9a958c" /><stop offset="1" stopColor="#dcd8cf" />
              </linearGradient>
              <pattern id="rivets" width="11" height="4" patternUnits="userSpaceOnUse"><circle cx="5.5" cy="2" r="1.1" fill="#3b2a1c" fillOpacity=".35" /></pattern>
              <clipPath id="bodyclip"><path d="M68 34H962Q970 34 970 42V250Q970 258 962 258H68Q60 258 60 250V42Q60 34 68 34Z" /></clipPath>
            </defs>
            <ellipse className="bus__shadow" cx="518" cy="306" rx="482" ry="13" />
            <g className="puffs"><circle className="puff" cx="58" cy="262" r="7" /><circle className="puff" cx="58" cy="262" r="7" /><circle className="puff" cx="58" cy="262" r="7" /></g>
            <path className="bus__exhaust" d="M66 252H50v6h16z" />
      
            <g className="body">
              {/* the chassis between the wheels: frame rail, fuel tank, battery box, air tank */}
              <g className="chassis"><rect className="frame" x="292" y="250" width="472" height="12" rx="2" /><rect x="430" y="248" width="96" height="22" rx="8" fill="url(#tank)" /><path className="tank-band" d="M452 248v22M504 248v22" /><rect className="battery" x="560" y="250" width="48" height="16" rx="2" /><rect x="336" y="252" width="62" height="14" rx="7" fill="url(#tank)" /></g>
              {/* ladder on the back: one rail bolted to the body, curving over into the roof rack */}
              <path className="bus__ladder" d="M53 226V50Q53 31 72 31H116" />
              <path className="bus__ladder-rung" d="M53 58H60M53 75H60M53 92H60M53 109H60M53 126H60M53 143H60M53 160H60M53 177H60M53 194H60M53 211H60" />
              <path className="bus__ladder-bracket" d="M53 72H61M53 140H61M53 208H61" />
      
              {/* roof carrier and the luggage riding on it */}
              <path className="bus__rack-post" d="M124 16V34M177 16V34M230 16V34M283 16V34M336 16V34M389 16V34M442 16V34M495 16V34M548 16V34M601 16V34M654 16V34M707 16V34M760 16V34M813 16V34M866 16V34" />
              <g className="luggage">
                <rect className="lg-trunk" x="168" y="8" width="74" height="22" rx="2" />
                <path className="lg-band" d="M168 14H242M168 24H242M205 8V30" /><rect className="lg-clasp" x="200" y="15" width="10" height="7" rx="1" />
                <path className="lg-tarp" d="M268 30C262 18 270 4 300 3C330 1 352 0 392 2C430 3 448 8 452 18C455 26 450 30 444 30Z" />
                <path className="lg-rope" d="M290 4L318 30M318 3L346 30M352 2L326 30M390 2L370 30M420 4L396 30M300 16H446" />
                <path className="lg-sack" d="M478 30C470 22 474 9 486 8C498 2 520 3 530 8C544 10 548 24 540 30Z" /><path className="lg-tie" d="M484 10C496 16 518 16 530 9" />
                <rect className="lg-case" x="566" y="12" width="52" height="18" rx="3" /><path className="lg-tie" d="M582 12V8H602V12" />
                <path className="lg-bundle" d="M646 30C640 20 650 10 672 10C700 8 724 12 728 22C730 28 726 30 720 30Z" /><path className="lg-rope" d="M660 12L676 30M690 10L700 30M712 12L708 30" />
              </g>
              <rect className="bus__rack" x="114" y="14" width="764" height="4" rx="2" />
              <rect className="bus__rack" x="114" y="29" width="764" height="3" rx="1.5" />
      
              {/* the cream body, its red livery, and the paint details */}
              <path className="bus__paint" d="M68 34H962Q970 34 970 42V250Q970 258 962 258H68Q60 258 60 250V42Q60 34 68 34Z" />
              <g clipPath="url(#bodyclip)">
                <path className="bus__red" d="M60 199H980V205H60Z" />
                <path className="bus__red" d="M60 210H980V239H60Z" />
                <path className="bus__pin" d="M60 215H980" />
                <path className="bus__pin2" d="M60 196.5H980" />
                {/* hand-painted gold flourishes at both ends of the red band */}
                <g className="bus__flourish">
                  <path d="M74 230C96 214 128 212 140 222C148 229 141 238 131 235C122 232 124 222 133 223" /><path d="M146 226C162 218 180 220 188 228" /><path d="M118 214q-6 -6 -14 -4M104 236q8 6 18 2" />
                  <path d="M932 230C916 222 888 220 876 226C868 231 874 238 882 236C890 234 888 226 880 226" /><path d="M864 224C852 220 836 220 828 226" />
                </g>
                <path className="bus__skirt" d="M60 242H980V262H60Z" />
                <path className="bus__seam" d="M184 168V244M282 168V244M380 168V244M478 168V244M576 168V244M680 168V244M744 168V244M858 168V244" />
                <rect x="60" y="86" width="920" height="4" fill="url(#rivets)" />
                <rect x="60" y="169" width="920" height="4" fill="url(#rivets)" />
                <rect x="60" y="244" width="920" height="4" fill="url(#rivets)" />
                <path className="bus__gutter" d="M62 44H950" />
                <rect x="60" y="163" width="920" height="5.5" fill="url(#chrome)" /><path className="bus__rail-shadow" d="M60 169H980" />
                <rect x="60" y="238.5" width="920" height="3.5" fill="url(#chrome)" />
                <path className="bus__sheen" d="M96 54H952" />
                <rect className="bus__roofcap" x="60" y="34" width="920" height="6" />
              </g>
      
              {/* the name, painted by hand along the side */}
              <text className="bus__name" id="bus-name" x="96" y="196">सफ़र का रेडियो</text>
              <text className="bus__reg" x="800" y="190" textAnchor="middle">BR 01 P 1975</text>
              <path className="bus__door" d="M682 88H738V244H682ZM710 88V244" />
      
              <path className="bus__shadeov" d="M68 34H962Q970 34 970 42V250Q970 258 962 258H68Q60 258 60 250V42Q60 34 68 34Z" fill="url(#shade)" />
              <path className="bus__tint" d="M68 34H962Q970 34 970 42V250Q970 258 962 258H68Q60 258 60 250V42Q60 34 68 34Z" />
      
              {/* glass, the people behind it, then the glass again, lightly, in front of them */}
              <g className="bus__windows"><rect x="92" y="94" width="86" height="70" rx="3" /><rect x="190" y="94" width="86" height="70" rx="3" /><rect x="288" y="94" width="86" height="70" rx="3" /><rect x="386" y="94" width="86" height="70" rx="3" /><rect x="484" y="94" width="86" height="70" rx="3" /><rect x="582" y="94" width="86" height="70" rx="3" /><path d="M751 94H849Q852 94 852 97V161Q852 164 849 164H751Q748 164 748 161V97Q748 94 751 94Z" /><path d="M867 94H937Q940 94 940 97V177Q940 180 937 180H867Q864 180 864 177V97Q864 94 867 94Z" /><path d="M950 86H961Q965 86 965 90V188Q965 192 961 192H950Q946 192 946 188V90Q946 86 950 86Z" /><rect x="688" y="96" width="18" height="64" rx="3" /><rect x="714" y="96" width="18" height="64" rx="3" /></g>
              {/* a bus steering wheel seen from the side: a big flat dish tilted back on a long column */}
              <path className="bus__column" d="M938 178L926 153" />
              <g transform="rotate(-24 922 150)"><ellipse className="bus__steer-rim" cx="922" cy="150" rx="14" ry="3.8" /><path className="bus__steer-spoke" d="M910 150H934" /><ellipse className="bus__steer-hub" cx="922" cy="150" rx="2.6" ry="1.4" /></g>
              <g className="riders">
                <g className="rider" transform="translate(114 164) scale(1)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.55 0.16 350)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.52 0.08 48)" /><path d="M7 -21C3 -12 -6 -4 -11 0H-3C2 -6 9 -14 13 -18Z" fill="oklch(0.8 0.14 85)" /><g className="head" style={{ '--d': '0.1s' } as React.CSSProperties}><path d="M-9.6 -36C-11 -51 11 -51 9.6 -36L10.5 -21Q0 -17 -10.5 -21Z" fill="oklch(0.2 0.02 40)" /><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.52 0.08 48)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.52 0.08 48)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.52 0.08 48)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.52 0.08 48)" /><path d="M-9 -38C-8 -48 8 -48 9 -38C4 -45 -4 -45 -9 -38Z" fill="oklch(0.2 0.02 40)" /><circle cx="0" cy="-40.5" r="1" fill="oklch(0.55 0.2 25)" /></g></g>
                <g className="rider" transform="translate(156 164) scale(0.72)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.62 0.13 240)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.6 0.08 55)" /><g className="head" style={{ '--d': '0.3s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.6 0.08 55)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.6 0.08 55)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.6 0.08 55)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.6 0.08 55)" /><path d="M-9 -37C-10 -50 10 -50 9 -37C6 -44 -6 -44 -9 -37Z" fill="oklch(0.2 0.02 40)" /><circle cx="-9.5" cy="-41" r="3" fill="oklch(0.2 0.02 40)" /><circle cx="9.5" cy="-41" r="3" fill="oklch(0.2 0.02 40)" /></g></g>
                <g className="rider" transform="translate(234 164) scale(1)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.9 0.02 90)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.46 0.07 45)" /><g className="head" style={{ '--d': '0.05s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.46 0.07 45)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.46 0.07 45)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.46 0.07 45)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.46 0.07 45)" /><path d="M-9 -37C-10 -50 10 -50 9 -37C7 -43 -7 -43 -9 -37Z" fill="oklch(0.2 0.02 40)" /><path d="M-3.6 -31q3.6 -2 7.2 0" stroke="oklch(0.2 0.02 40)" strokeWidth="1.7" fill="none" /></g><path d="M11 -15C18 -11 24 -5 29 0H19C16 -4 12 -7 9 -9Z" fill="oklch(0.9 0.02 90)" /><ellipse cx="27" cy="-1.5" rx="4" ry="2.6" fill="oklch(0.46 0.07 45)" /></g>
                <g className="rider" transform="translate(316 164) scale(1)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.94 0.01 90)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.68 0.07 62)" /><g className="head" style={{ '--d': '0.4s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.68 0.07 62)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.68 0.07 62)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.68 0.07 62)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.68 0.07 62)" /><path d="M-9 -37C-10 -46 10 -46 9 -37C7 -41 -7 -41 -9 -37Z" fill="oklch(0.82 0.01 80)" /><path d="M-8 -44H8L7 -50H-7Z" fill="oklch(0.95 0.01 90)" /><g fill="none" stroke="oklch(0.2 0.02 40)" strokeWidth=".9"><circle cx="-3.6" cy="-37" r="2.4" /><circle cx="3.6" cy="-37" r="2.4" /><path d="M-1.2 -37H1.2" /></g><path d="M-3.4 -31q3.4 -1.6 6.8 0" stroke="oklch(0.82 0.01 80)" strokeWidth="1.6" fill="none" /></g></g>
                <g className="rider" transform="translate(352 164) scale(0.96)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.5 0.13 160)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.72 0.06 65)" /><path d="M7 -21C3 -12 -6 -4 -11 0H-3C2 -6 9 -14 13 -18Z" fill="oklch(0.62 0.18 30)" /><g className="head" style={{ '--d': '0.2s' } as React.CSSProperties}><path d="M-9.6 -36C-11 -51 11 -51 9.6 -36L10.5 -21Q0 -17 -10.5 -21Z" fill="oklch(0.2 0.02 40)" /><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.72 0.06 65)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.72 0.06 65)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.72 0.06 65)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.72 0.06 65)" /><path d="M-9 -38C-8 -48 8 -48 9 -38C4 -45 -4 -45 -9 -38Z" fill="oklch(0.2 0.02 40)" /><circle cx="0" cy="-40.5" r="1" fill="oklch(0.55 0.2 25)" /></g></g>
                <g className="rider" transform="translate(430 164) scale(1)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.55 0.12 255)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.6 0.08 55)" /><g className="head" style={{ '--d': '0.35s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.6 0.08 55)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.6 0.08 55)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.6 0.08 55)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.6 0.08 55)" /><path d="M-9 -37C-10 -50 10 -50 9 -37C7 -43 -7 -43 -9 -37Z" fill="oklch(0.2 0.02 40)" /><path d="M-3.6 -31q3.6 -2 7.2 0" stroke="oklch(0.2 0.02 40)" strokeWidth="1.7" fill="none" /></g></g>
                <g className="rider" transform="translate(512 164) scale(0.97)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.66 0.14 60)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.52 0.08 48)" /><g className="head" style={{ '--d': '0s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.52 0.08 48)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.52 0.08 48)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.52 0.08 48)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.52 0.08 48)" /><path d="M-9 -37C-10 -50 10 -50 9 -37C7 -43 -7 -43 -9 -37Z" fill="oklch(0.2 0.02 40)" /><path d="M-3.6 -31q3.6 -2 7.2 0" stroke="oklch(0.2 0.02 40)" strokeWidth="1.7" fill="none" /></g></g>
                <g className="rider" transform="translate(552 164) scale(1)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.48 0.15 300)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.68 0.07 62)" /><path d="M7 -21C3 -12 -6 -4 -11 0H-3C2 -6 9 -14 13 -18Z" fill="oklch(0.85 0.06 90)" /><g className="head" style={{ '--d': '0.25s' } as React.CSSProperties}><path d="M-9.6 -36C-11 -51 11 -51 9.6 -36L10.5 -21Q0 -17 -10.5 -21Z" fill="oklch(0.2 0.02 40)" /><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.68 0.07 62)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.68 0.07 62)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.68 0.07 62)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.68 0.07 62)" /><path d="M-9 -38C-8 -48 8 -48 9 -38C4 -45 -4 -45 -9 -38Z" fill="oklch(0.2 0.02 40)" /><circle cx="0" cy="-40.5" r="1" fill="oklch(0.55 0.2 25)" /></g></g>
                <g className="rider" transform="translate(626 164) scale(1)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.45 0.08 140)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.46 0.07 45)" /><g className="head" style={{ '--d': '0.15s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.46 0.07 45)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.46 0.07 45)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.46 0.07 45)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.46 0.07 45)" /><path d="M-9 -37C-10 -50 10 -50 9 -37C7 -43 -7 -43 -9 -37Z" fill="oklch(0.2 0.02 40)" /><path d="M-3.6 -31q3.6 -2 7.2 0" stroke="oklch(0.2 0.02 40)" strokeWidth="1.7" fill="none" /></g><path d="M11 -15C18 -11 24 -5 29 0H19C16 -4 12 -7 9 -9Z" fill="oklch(0.45 0.08 140)" /><ellipse cx="27" cy="-1.5" rx="4" ry="2.6" fill="oklch(0.46 0.07 45)" /></g>
                <g className="rider" transform="translate(778 164) scale(0.97)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.9 0.03 85)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.52 0.08 48)" /><g className="head" style={{ '--d': '0.3s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.52 0.08 48)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.52 0.08 48)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.52 0.08 48)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.52 0.08 48)" /><path d="M-9 -37C-10 -46 10 -46 9 -37C7 -41 -7 -41 -9 -37Z" fill="oklch(0.82 0.01 80)" /><path d="M-8 -44H8L7 -50H-7Z" fill="oklch(0.95 0.01 90)" /><g fill="none" stroke="oklch(0.2 0.02 40)" strokeWidth=".9"><circle cx="-3.6" cy="-37" r="2.4" /><circle cx="3.6" cy="-37" r="2.4" /><path d="M-1.2 -37H1.2" /></g><path d="M-3.4 -31q3.4 -1.6 6.8 0" stroke="oklch(0.82 0.01 80)" strokeWidth="1.6" fill="none" /></g></g>
                <g className="rider" transform="translate(822 164) scale(1)"><path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.6 0.15 20)" /><path d="M-4 -21L0 -15L4 -21Z" fill="oklch(0.6 0.08 55)" /><path d="M7 -21C3 -12 -6 -4 -11 0H-3C2 -6 9 -14 13 -18Z" fill="oklch(0.75 0.12 140)" /><g className="head" style={{ '--d': '0.12s' } as React.CSSProperties}><path d="M-9.6 -36C-11 -51 11 -51 9.6 -36L10.5 -21Q0 -17 -10.5 -21Z" fill="oklch(0.2 0.02 40)" /><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.6 0.08 55)" /><ellipse cx="-8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.6 0.08 55)" /><ellipse cx="8.6" cy="-35" rx="1.8" ry="3" fill="oklch(0.6 0.08 55)" /><ellipse cx="0" cy="-36" rx="8.6" ry="10" fill="oklch(0.6 0.08 55)" /><path d="M-9 -38C-8 -48 8 -48 9 -38C4 -45 -4 -45 -9 -38Z" fill="oklch(0.2 0.02 40)" /><circle cx="0" cy="-40.5" r="1" fill="oklch(0.55 0.2 25)" /></g></g>
                <g className="rider rider--crew is-on" transform="translate(886 180)">
                <path d="M-17 0C-17 -16 -12 -21 0 -21C12 -21 17 -16 17 0Z" fill="oklch(0.64 0.07 88)" />
                <g className="head" style={{ '--d': '0.2s' } as React.CSSProperties}><rect x="-3.5" y="-28" width="7" height="8" fill="oklch(0.6 0.08 55)" /><ellipse cx="0" cy="-36" rx="8.4" ry="10" fill="oklch(0.6 0.08 55)" /><path d="M7.6 -38l3.4 3.4l-3.4 1.2Z" fill="oklch(0.6 0.08 55)" /><ellipse cx="-2" cy="-35" rx="1.8" ry="3" fill="oklch(0.6 0.08 55)" /><path d="M-8.6 -35C-10 -49 8 -50 8.4 -40C3 -44 -4 -42 -8.6 -35Z" fill="oklch(0.2 0.02 40)" /><path d="M5 -31.5h4.5" stroke="oklch(0.2 0.02 40)" strokeWidth="1.8" /></g>
                <path d="M3 -18C14 -17 25 -22 35 -31L38 -27C28 -18 16 -11 3 -11Z" fill="oklch(0.64 0.07 88)" /><circle cx="37" cy="-30" r="3.2" fill="oklch(0.6 0.08 55)" />
              </g>
                <g className="rider rider--crew is-on" transform="translate(710 164)">
                <path d="M-15 0C-15 -30 -12 -44 0 -44C12 -44 15 -30 15 0Z" fill="oklch(0.64 0.07 88)" />
                <g className="head" style={{ '--d': '0.45s' } as React.CSSProperties}><rect x="-3.5" y="-51" width="7" height="8" fill="oklch(0.46 0.07 45)" /><ellipse cx="0" cy="-58" rx="8.4" ry="10" fill="oklch(0.46 0.07 45)" /><path d="M-9 -59C-10 -72 10 -72 9 -59C7 -65 -7 -65 -9 -59Z" fill="oklch(0.2 0.02 40)" /><path d="M-3.6 -53q3.6 -2 7.2 0" stroke="oklch(0.2 0.02 40)" strokeWidth="1.7" fill="none" /></g>
                <path d="M-12 -40L12 -8" stroke="oklch(0.38 0.06 45)" strokeWidth="3" /><rect x="5" y="-12" width="15" height="12" rx="2" fill="oklch(0.42 0.07 45)" />
              </g>
              </g>
              <g className="bus__glassov"><rect x="92" y="94" width="86" height="70" rx="3" /><rect x="190" y="94" width="86" height="70" rx="3" /><rect x="288" y="94" width="86" height="70" rx="3" /><rect x="386" y="94" width="86" height="70" rx="3" /><rect x="484" y="94" width="86" height="70" rx="3" /><rect x="582" y="94" width="86" height="70" rx="3" /><path d="M751 94H849Q852 94 852 97V161Q852 164 849 164H751Q748 164 748 161V97Q748 94 751 94Z" /><path d="M867 94H937Q940 94 940 97V177Q940 180 937 180H867Q864 180 864 177V97Q864 94 867 94Z" /><path d="M950 86H961Q965 86 965 90V188Q965 192 961 192H950Q946 192 946 188V90Q946 86 950 86Z" /><rect x="688" y="96" width="18" height="64" rx="3" /><rect x="714" y="96" width="18" height="64" rx="3" /></g>
              <g className="bus__wintop"><rect x="92" y="94" width="86" height="13" rx="3" fill="url(#wintop)" /><rect x="190" y="94" width="86" height="13" rx="3" fill="url(#wintop)" /><rect x="288" y="94" width="86" height="13" rx="3" fill="url(#wintop)" /><rect x="386" y="94" width="86" height="13" rx="3" fill="url(#wintop)" /><rect x="484" y="94" width="86" height="13" rx="3" fill="url(#wintop)" /><rect x="582" y="94" width="86" height="13" rx="3" fill="url(#wintop)" /><rect x="748" y="94" width="104" height="13" rx="3" fill="url(#wintop)" /><rect x="864" y="94" width="76" height="13" rx="3" fill="url(#wintop)" /><rect x="946" y="86" width="19" height="13" rx="4" fill="url(#wintop)" /></g>
              <path className="bus__sill" d="M96 166.5h78M194 166.5h78M292 166.5h78M390 166.5h78M488 166.5h78M586 166.5h78M752 166.5h96M868 182.5h68" />
              {/* inside the front glass: the grab rail by the steps, and the first seat's back */}
              
              <g className="bus__garland"><circle className="mg2" cx="870" cy="103" r="3" /><circle className="mg1" cx="879.1" cy="106.5" r="3" /><circle className="mg2" cx="888.3" cy="109.3" r="3" /><circle className="mg1" cx="897.4" cy="110.8" r="3" /><circle className="mg2" cx="906.6" cy="110.8" r="3" /><circle className="mg1" cx="915.7" cy="109.3" r="3" /><circle className="mg2" cx="924.9" cy="106.5" r="3" /><circle className="mg1" cx="934" cy="103" r="3" /></g>
              {/* truck-art arches painted across the top of each window */}
              <g className="bus__valance"><path className="val" d="M94 109Q135 91 176 109V97Q176 94 172 94H98Q94 94 94 97Z" /><path className="val-edge" d="M94 109Q135 91 176 109" /><circle className="val-dot" cx="113.5" cy="99.5" r="1.6" /><circle className="val-dot" cx="135" cy="99.5" r="1.6" /><circle className="val-dot" cx="156.5" cy="99.5" r="1.6" /><path className="val" d="M192 109Q233 91 274 109V97Q274 94 270 94H196Q192 94 192 97Z" /><path className="val-edge" d="M192 109Q233 91 274 109" /><circle className="val-dot" cx="211.5" cy="99.5" r="1.6" /><circle className="val-dot" cx="233" cy="99.5" r="1.6" /><circle className="val-dot" cx="254.5" cy="99.5" r="1.6" /><path className="val" d="M290 109Q331 91 372 109V97Q372 94 368 94H294Q290 94 290 97Z" /><path className="val-edge" d="M290 109Q331 91 372 109" /><circle className="val-dot" cx="309.5" cy="99.5" r="1.6" /><circle className="val-dot" cx="331" cy="99.5" r="1.6" /><circle className="val-dot" cx="352.5" cy="99.5" r="1.6" /><path className="val" d="M388 109Q429 91 470 109V97Q470 94 466 94H392Q388 94 388 97Z" /><path className="val-edge" d="M388 109Q429 91 470 109" /><circle className="val-dot" cx="407.5" cy="99.5" r="1.6" /><circle className="val-dot" cx="429" cy="99.5" r="1.6" /><circle className="val-dot" cx="450.5" cy="99.5" r="1.6" /><path className="val" d="M486 109Q527 91 568 109V97Q568 94 564 94H490Q486 94 486 97Z" /><path className="val-edge" d="M486 109Q527 91 568 109" /><circle className="val-dot" cx="505.5" cy="99.5" r="1.6" /><circle className="val-dot" cx="527" cy="99.5" r="1.6" /><circle className="val-dot" cx="548.5" cy="99.5" r="1.6" /><path className="val" d="M584 109Q625 91 666 109V97Q666 94 662 94H588Q584 94 584 97Z" /><path className="val-edge" d="M584 109Q625 91 666 109" /><circle className="val-dot" cx="603.5" cy="99.5" r="1.6" /><circle className="val-dot" cx="625" cy="99.5" r="1.6" /><circle className="val-dot" cx="646.5" cy="99.5" r="1.6" /><path className="val" d="M750 109Q800 91 850 109V97Q850 94 846 94H754Q750 94 750 97Z" /><path className="val-edge" d="M750 109Q800 91 850 109" /><circle className="val-dot" cx="774" cy="99.5" r="1.6" /><circle className="val-dot" cx="800" cy="99.5" r="1.6" /><circle className="val-dot" cx="826" cy="99.5" r="1.6" /></g>
              <g className="bus__curtains"><path className="bus__curtain c1" d="M94 96h14v48q-7 10 -14 0z" /><path className="bus__fold" d="M99 98v44M104 98v44" /><path className="bus__curtain c2" d="M358 96h14v48q-7 10 -14 0z" /><path className="bus__fold" d="M363 98v44M368 98v44" /><path className="bus__curtain c3" d="M388 96h14v48q-7 10 -14 0z" /><path className="bus__fold" d="M393 98v44M398 98v44" /><path className="bus__curtain c1" d="M652 96h14v48q-7 10 -14 0z" /><path className="bus__fold" d="M657 98v44M662 98v44" /></g>
              <g className="bus__frames">
                <rect x="92" y="94" width="86" height="70" rx="3" /><path d="M135 94V164M92 120H178M92 140H178" /><rect x="190" y="94" width="86" height="70" rx="3" /><path d="M233 94V164M190 120H276M190 140H276" /><rect x="288" y="94" width="86" height="70" rx="3" /><path d="M331 94V164M288 120H374M288 140H374" /><rect x="386" y="94" width="86" height="70" rx="3" /><path d="M429 94V164M386 120H472M386 140H472" /><rect x="484" y="94" width="86" height="70" rx="3" /><path d="M527 94V164M484 120H570M484 140H570" /><rect x="582" y="94" width="86" height="70" rx="3" /><path d="M625 94V164M582 120H668M582 140H668" />
                <path d="M751 94H849Q852 94 852 97V161Q852 164 849 164H751Q748 164 748 161V97Q748 94 751 94Z" /><path d="M867 94H937Q940 94 940 97V177Q940 180 937 180H867Q864 180 864 177V97Q864 94 867 94Z" /><path d="M950 86H961Q965 86 965 90V188Q965 192 961 192H950Q946 192 946 188V90Q946 86 950 86Z" />
              </g>
              <g className="bus__glint">
                <rect x="92" y="94" width="86" height="70" rx="3" fill="url(#glint)" /><rect x="190" y="94" width="86" height="70" rx="3" fill="url(#glint)" /><rect x="288" y="94" width="86" height="70" rx="3" fill="url(#glint)" /><rect x="386" y="94" width="86" height="70" rx="3" fill="url(#glint)" /><rect x="484" y="94" width="86" height="70" rx="3" fill="url(#glint)" /><rect x="582" y="94" width="86" height="70" rx="3" fill="url(#glint)" />
                <path d="M751 94H849Q852 94 852 97V161Q852 164 849 164H751Q748 164 748 161V97Q748 94 751 94Z" fill="url(#glint)" /><path d="M867 94H937Q940 94 940 97V177Q940 180 937 180H867Q864 180 864 177V97Q864 94 867 94Z" fill="url(#glint)" /><path d="M950 86H961Q965 86 965 90V188Q965 192 961 192H950Q946 192 946 188V90Q946 86 950 86Z" fill="url(#glint)" />
              </g>
      
              {/* step under the door, mudflaps, wheel arches */}
              <rect className="bus__step" x="676" y="248" width="68" height="12" rx="2" />
              <path className="bus__arch" d="M180 258A56 56 0 0 1 292 258Z" /><path className="bus__arch-lip" d="M180 258A56 56 0 0 1 292 258" /><path className="bus__arch" d="M766 258A56 56 0 0 1 878 258Z" /><path className="bus__arch-lip" d="M766 258A56 56 0 0 1 878 258" />
              <rect className="bus__flap" x="170" y="226" width="12" height="44" rx="2" /><rect className="bus__reflector" x="173" y="258" width="6" height="8" rx="1" /><rect className="bus__flap" x="756" y="226" width="12" height="44" rx="2" /><rect className="bus__reflector" x="759" y="258" width="6" height="8" rx="1" />
      
              {/* front: long "rabbit-ear" mirrors, corner lamps, headlamp pod, fog lamp, bumper */}
              <path className="bus__mirror-arm" d="M960 42C974 36 984 40 988 52" />
              <rect className="bus__mirror" x="983" y="50" width="10" height="28" rx="4" />
              <rect className="bus__corner" x="950" y="38" width="7" height="4" rx="1" /><rect className="bus__corner" x="960" y="38" width="7" height="4" rx="1" />
              {/* a square headlamp in a chrome bezel, an indicator below it, and a straight steel bumper */}
              <rect className="bus__lamp-ring" x="945" y="209" width="24" height="17" rx="2.5" fill="url(#chrome)" /><rect className="bus__lamp" x="948" y="212" width="18" height="11" rx="1.5" />
              <rect className="bus__indicator" x="951" y="229" width="15" height="6" rx="1.5" />
              <path className="bus__bumper" d="M930 238H976Q979 238 979 241V247Q979 250 976 250H930Z" />
              <path className="bus__bumper-chrome" d="M930 239.5H977" />
              <rect className="bus__plate" x="975.5" y="239" width="3.5" height="9" rx="1" />
              <rect className="bus__tailbezel" x="55" y="192" width="12" height="40" rx="4" fill="url(#chrome)" /><rect className="bus__tail" x="57" y="195" width="8" height="18" rx="2" /><rect className="bus__indicator" x="57" y="215" width="8" height="7" rx="2" /><rect className="bus__reflector" x="57" y="224" width="8" height="5" rx="1.5" />
              <rect className="bus__handle" x="716" y="170" width="14" height="4" rx="2" fill="url(#chrome)" />
              <g className="bus__markers"><circle cx="104" cy="39" r="2.4" /><circle cx="148" cy="39" r="2.4" /><circle cx="192" cy="39" r="2.4" /><circle cx="236" cy="39" r="2.4" /><circle cx="280" cy="39" r="2.4" /><circle cx="324" cy="39" r="2.4" /><circle cx="368" cy="39" r="2.4" /><circle cx="412" cy="39" r="2.4" /><circle cx="456" cy="39" r="2.4" /><circle cx="500" cy="39" r="2.4" /><circle cx="544" cy="39" r="2.4" /><circle cx="588" cy="39" r="2.4" /><circle cx="632" cy="39" r="2.4" /><circle cx="676" cy="39" r="2.4" /><circle cx="720" cy="39" r="2.4" /><circle cx="764" cy="39" r="2.4" /><circle cx="808" cy="39" r="2.4" /><circle cx="852" cy="39" r="2.4" /><circle cx="896" cy="39" r="2.4" /></g>
              {/* the horn, when you tap the bus */}
              <g className="horn-waves" transform="translate(1006 214)"><path d="M0 -10q8 10 0 20" /><path d="M8 -18q14 18 0 36" /><path d="M16 -26q20 26 0 52" /></g>
            </g>
            <path className="bus__beam" d="M968 217L1250 186L1250 262Z" fill="url(#beam)" />
      
            <g className="wheel" transform="translate(236 266)">
              <circle r="44" className="tyre" /><circle r="40.5" className="tread" /><circle r="34" className="sidewall" />
              <circle r="28" className="rim" /><circle r="27" className="rim-edge" /><circle r="22" className="rim-ring" />
              <ellipse className="vent" cx="17.5" cy="0" rx="4.2" ry="3" transform="rotate(0 17.5 0)" /><ellipse className="vent" cx="8.8" cy="15.2" rx="4.2" ry="3" transform="rotate(60 8.8 15.2)" /><ellipse className="vent" cx="-8.7" cy="15.2" rx="4.2" ry="3" transform="rotate(120 -8.7 15.2)" /><ellipse className="vent" cx="-17.5" cy="0" rx="4.2" ry="3" transform="rotate(180 -17.5 0)" /><ellipse className="vent" cx="-8.8" cy="-15.2" rx="4.2" ry="3" transform="rotate(240 -8.8 -15.2)" /><ellipse className="vent" cx="8.8" cy="-15.2" rx="4.2" ry="3" transform="rotate(300 8.8 -15.2)" />
              <circle className="bolt" cx="10.8" cy="6.2" r="1.9" /><circle className="bolt" cx="0" cy="12.5" r="1.9" /><circle className="bolt" cx="-10.8" cy="6.2" r="1.9" /><circle className="bolt" cx="-10.8" cy="-6.3" r="1.9" /><circle className="bolt" cx="0" cy="-12.5" r="1.9" /><circle className="bolt" cx="10.8" cy="-6.3" r="1.9" />
              <circle r="8.5" className="hubcap" fill="url(#hubcap)" /><circle r="3" className="hub" />
            </g>
            <g className="wheel" transform="translate(822 266)">
              <circle r="44" className="tyre" /><circle r="40.5" className="tread" /><circle r="34" className="sidewall" />
              <circle r="28" className="rim" /><circle r="27" className="rim-edge" /><circle r="22" className="rim-ring" />
              <ellipse className="vent" cx="17.5" cy="0" rx="4.2" ry="3" transform="rotate(0 17.5 0)" /><ellipse className="vent" cx="8.8" cy="15.2" rx="4.2" ry="3" transform="rotate(60 8.8 15.2)" /><ellipse className="vent" cx="-8.7" cy="15.2" rx="4.2" ry="3" transform="rotate(120 -8.7 15.2)" /><ellipse className="vent" cx="-17.5" cy="0" rx="4.2" ry="3" transform="rotate(180 -17.5 0)" /><ellipse className="vent" cx="-8.8" cy="-15.2" rx="4.2" ry="3" transform="rotate(240 -8.8 -15.2)" /><ellipse className="vent" cx="8.8" cy="-15.2" rx="4.2" ry="3" transform="rotate(300 8.8 -15.2)" />
              <circle className="bolt" cx="10.8" cy="6.2" r="1.9" /><circle className="bolt" cx="0" cy="12.5" r="1.9" /><circle className="bolt" cx="-10.8" cy="6.2" r="1.9" /><circle className="bolt" cx="-10.8" cy="-6.3" r="1.9" /><circle className="bolt" cx="0" cy="-12.5" r="1.9" /><circle className="bolt" cx="10.8" cy="-6.3" r="1.9" />
              <circle r="8.5" className="hubcap" fill="url(#hubcap)" /><circle r="3" className="hub" />
            </g>
          </svg>
      {/* the route board painted above the windows: what is playing */}
      <p className="bus__board"><span className="board__song"><span id="board-song">Bus Radio</span></span></p>
    </div>
  );
}
