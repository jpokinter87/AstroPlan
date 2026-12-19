/**
 * Logo AstroPlan redessiné en SVG (d'après src/astroplan/assets/icons/astroplan.png), animé plan
 * par plan dans mobile.css (.sp-*) : lueur, arc et graduations, montagne, puis l'étoile monte sur
 * l'arc jusqu'au sommet. Sans animation (mode Nuit), le logo s'affiche tel quel.
 */

const CX = 256;
const CY = 305;
const R = 188;
const END = 112; // extrémités de l'arc, en degrés depuis le sommet
const GAP = 12; // ouverture de l'arc autour de l'étoile

function at(deg: number, r: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}

function arc(from: number, to: number): string {
  const [x1, y1] = at(from, R);
  const [x2, y2] = at(to, R);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}A${R} ${R} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

// Graduations tous les 6°, plus longues tous les 30° ; allumées de gauche à droite.
const TICKS = Array.from({ length: (2 * 108) / 6 + 1 }, (_, i) => -108 + 6 * i)
  .filter((deg) => Math.abs(deg) > GAP + 4)
  .map((deg) => {
    const long = deg % 30 === 0;
    const [x1, y1] = at(deg, R - 12);
    const [x2, y2] = at(deg, R - (long ? 26 : 19));
    return { deg, long, x1, y1, x2, y2 };
  });

// Sapin : trois étages de triangles, pied (x, y), hauteur h.
function fir(x: number, y: number, h: number): string {
  const w = h * 0.42;
  const tier = (top: number, bottom: number, half: number) =>
    `M${x} ${top}L${x + half} ${bottom}L${x - half} ${bottom}Z`;
  return (
    tier(y - h, y - h * 0.55, w * 0.55) +
    tier(y - h * 0.75, y - h * 0.28, w * 0.75) +
    tier(y - h * 0.5, y, w)
  );
}

const TREES =
  fir(104, 352, 22) +
  fir(128, 345, 24) +
  fir(151, 340, 36) +
  fir(172, 336, 26) +
  fir(377, 340, 24) +
  fir(392, 344, 20) +
  fir(409, 346, 32);

const STAR = "M0 -30C3 -7 7 -3 30 0C7 3 3 7 0 30C-3 7 -7 3 -30 0C-7 -3 -3 -7 0 -30Z";

export function SplashLogo() {
  const [sx, sy] = at(0, R);
  return (
    <svg className="sp-logo" viewBox="0 0 512 512" role="img" aria-label="Logo AstroPlan">
      <defs>
        <clipPath id="sp-frame">
          <rect x="10" y="10" width="492" height="492" rx="96" />
        </clipPath>
        <radialGradient id="sp-glow" cx="256" cy="250" r="230" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c8862f" stopOpacity="0.45" />
          <stop offset="0.55" stopColor="#7a4d1c" stopOpacity="0.18" />
          <stop offset="1" stopColor="#1a1410" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sp-halo">
          <stop offset="0" stopColor="#ffd58a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffb347" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g className="sp-frame">
        <rect x="10" y="10" width="492" height="492" rx="96" fill="#17120e" />
        <rect
          x="10"
          y="10"
          width="492"
          height="492"
          rx="96"
          fill="none"
          stroke="#b77d3d"
          strokeWidth="5"
        />
      </g>

      <g clipPath="url(#sp-frame)">
        <rect className="sp-glow" x="0" y="0" width="512" height="512" fill="url(#sp-glow)" />

        <g stroke="#d9a04c" strokeLinecap="round" fill="none">
          <path className="sp-arc sp-arc-left" d={arc(-END, -GAP)} strokeWidth="6" pathLength={1} />
          <path className="sp-arc sp-arc-right" d={arc(GAP, END)} strokeWidth="6" pathLength={1} />
          {TICKS.map((t) => (
            <line
              key={t.deg}
              className="sp-tick"
              style={{ animationDelay: `${(0.3 + ((t.deg + 108) / 216) * 1.1).toFixed(2)}s` }}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              strokeWidth={t.long ? 4 : 3}
            />
          ))}
        </g>

        <g className="sp-land">
          <path
            d="M0 392C70 372 140 352 196 330L252 304L306 324C372 348 440 368 512 384V512H0Z"
            fill="#0d0a08"
          />
          <path d={TREES} fill="#0d0a08" />
          <path d="M0 430C120 408 260 404 512 436V512H0Z" fill="#070504" />
        </g>

        <g className="sp-star-orbit">
          <g transform={`translate(${sx} ${sy})`}>
            <g className="sp-star">
              <circle className="sp-halo" r="44" fill="url(#sp-halo)" opacity="0.55" />
              <path d={STAR} fill="#f4b955" />
              <path d={STAR} fill="#ffe3a6" transform="scale(0.45)" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
