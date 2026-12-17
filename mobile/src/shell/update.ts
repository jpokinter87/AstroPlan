/** Vérification de mise à jour : dernière Release GitHub contre la version installée. */

export const LATEST_RELEASE_URL =
  "https://api.github.com/repos/jpokinter87/AstroPlan/releases/latest";

export interface AvailableUpdate {
  version: string;
  apkUrl: string;
}

function parts(version: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  return m ? m.slice(1).map(Number) : null;
}

export function isNewer(candidate: string, current: string): boolean {
  const a = parts(candidate);
  const b = parts(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

/** La Release annonce une mise à jour si elle est plus récente et porte un APK. */
export function pickUpdate(release: unknown, current: string): AvailableUpdate | null {
  const r = release as { tag_name?: unknown; assets?: unknown };
  if (typeof r?.tag_name !== "string" || !isNewer(r.tag_name, current)) return null;
  const assets = Array.isArray(r.assets) ? (r.assets as { name?: unknown; browser_download_url?: unknown }[]) : [];
  const apk = assets.find((a) => typeof a.name === "string" && a.name.endsWith(".apk"));
  if (!apk || typeof apk.browser_download_url !== "string") return null;
  return { version: r.tag_name.replace(/^v/, ""), apkUrl: apk.browser_download_url };
}

/** Hors ligne ou GitHub injoignable : pas de mise à jour annoncée, sans message. */
export async function checkForUpdate(
  current: string,
  fetchFn: typeof fetch = fetch,
): Promise<AvailableUpdate | null> {
  try {
    const res = await fetchFn(LATEST_RELEASE_URL, { headers: { Accept: "application/vnd.github+json" } });
    return res.ok ? pickUpdate(await res.json(), current) : null;
  } catch {
    return null;
  }
}
