/** Filtre SVG DriftApp : en mode nuit, ne laisse passer que le canal rouge pur. */
export function NightRedFilter() {
  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute" }}
      aria-hidden="true"
      focusable="false"
    >
      <filter id="night-red" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values="1 0.6 0.2 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" />
      </filter>
    </svg>
  );
}
