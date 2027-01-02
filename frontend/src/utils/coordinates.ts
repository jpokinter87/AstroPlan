/** Parseurs tolérants de coordonnées célestes J2000 (degrés décimaux ou sexagésimal). */

/**
 * Parse une Ascension Droite en degrés `[0, 360[`.
 * Accepte :
 * - degrés décimaux : `83.822`, `83,822`, `83.822°`
 * - heures sexagésimales : `05h 35m 17.3s`, `05:35:17.3`, `5 35 17`
 */
export function parseRaInput(raw: string): number | null {
  const s = raw.trim().replace(/,/g, ".");
  if (!s) return null;

  // Format sexagésimal (contient h, :, ou plusieurs nombres séparés par des espaces)
  const hasHmsMarker = /[hHmMsS:]/.test(s);
  const tokens = s
    .replace(/[hHmMsS°dD'′"″:]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 1 && !hasHmsMarker) {
    const deg = Number(tokens[0]);
    if (!Number.isFinite(deg) || deg < 0 || deg >= 360) return null;
    return Math.round(deg * 100000) / 100000;
  }

  if (tokens.length >= 1 && tokens.length <= 3) {
    const h = Number(tokens[0]);
    const m = tokens.length >= 2 ? Number(tokens[1]) : 0;
    const sec = tokens.length === 3 ? Number(tokens[2]) : 0;
    if (
      !Number.isFinite(h) ||
      !Number.isFinite(m) ||
      !Number.isFinite(sec) ||
      h < 0 ||
      h >= 24 ||
      m < 0 ||
      m >= 60 ||
      sec < 0 ||
      sec >= 60
    ) {
      return null;
    }
    const deg = (h + m / 60 + sec / 3600) * 15;
    if (deg < 0 || deg >= 360) return null;
    return Math.round(deg * 100000) / 100000;
  }
  return null;
}

/**
 * Parse une Déclinaison en degrés `[-90, 90]`.
 * Accepte :
 * - degrés décimaux : `-5.391`, `+41,269`, `41.269°`
 * - sexagésimal : `-05° 23' 28"`, `+41:16:09`, `-5 23 28`
 */
export function parseDecInput(raw: string): number | null {
  const s = raw.trim().replace(/,/g, ".").replace(/−/g, "-");
  if (!s) return null;

  const sign = s.startsWith("-") ? -1 : 1;
  const unsigned = s.replace(/^[+-]\s*/, "");
  const hasDmsMarker = /[dD°'′"″:]/.test(unsigned);
  const tokens = unsigned
    .replace(/[dD°'′"″:]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 1 && !hasDmsMarker) {
    const deg = sign * Number(tokens[0]);
    if (!Number.isFinite(deg) || deg < -90 || deg > 90) return null;
    return Math.round(deg * 100000) / 100000;
  }

  if (tokens.length >= 1 && tokens.length <= 3) {
    const d = Number(tokens[0]);
    const m = tokens.length >= 2 ? Number(tokens[1]) : 0;
    const sec = tokens.length === 3 ? Number(tokens[2]) : 0;
    if (
      !Number.isFinite(d) ||
      !Number.isFinite(m) ||
      !Number.isFinite(sec) ||
      d < 0 ||
      d > 90 ||
      m < 0 ||
      m >= 60 ||
      sec < 0 ||
      sec >= 60
    ) {
      return null;
    }
    const deg = sign * (d + m / 60 + sec / 3600);
    if (deg < -90 || deg > 90) return null;
    return Math.round(deg * 100000) / 100000;
  }
  return null;
}
