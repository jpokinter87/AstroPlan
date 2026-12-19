import { useEffect, useState } from "react";
import { api } from "../api/client";
import { CollapsibleSection } from "../components/CollapsibleSection";
import { HorizonEditor } from "../components/HorizonEditor";
import { NumberInput } from "../components/NumberInput";
import { PanoramaHorizonModal } from "../components/PanoramaHorizonModal";
import { SiteMap } from "../components/SiteMap";
import type { GeocodeResult, HorizonPoint, ImportReport, Site } from "../types/astro";
import { simplifyHorizon } from "../utils/horizonSimplify";
import { describeImportReport } from "../utils/configExchange";
import { SKY_CHOICES, SKY_LEVEL_LABELS, skyLevelForBortle } from "../utils/format";

interface SitesPageProps {
  sites: Site[];
  onRefresh: (selectDefault?: boolean) => Promise<void>;
  onRefreshRigs: () => Promise<void>;
}

/** Nouveau site : position à renseigner (champs vides, enregistrement refusé sans elle). */
const EMPTY_SITE: Site = {
  id: "",
  name: "",
  latitude_deg: Number.NaN,
  longitude_deg: Number.NaN,
  elevation_m: 200,
  timezone: "",
  bortle_class: 5,
  min_useful_altitude_deg: 20,
  horizon_points: [],
  is_default: false,
};

export function SitesPage({ sites, onRefresh, onRefreshRigs }: SitesPageProps) {
  const [selectedId, setSelectedId] = useState<string | "new">(sites[0]?.id ?? "new");
  const [form, setForm] = useState<Site>(sites[0] ?? EMPTY_SITE);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cityQuery, setCityQuery] = useState("");
  const [cityResults, setCityResults] = useState<GeocodeResult[] | null>(null);
  const [showPanoModal, setShowPanoModal] = useState(false);
  const [finesseDeg, setFinesseDeg] = useState(1.5);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [showMap, setShowMap] = useState(false);
  // Import de configuration : texte du fichier choisi et aperçu à confirmer.
  const [pendingImport, setPendingImport] = useState<{ text: string; report: ImportReport } | null>(
    null,
  );

  useEffect(() => {
    if (selectedId === "new") return;
    const found = sites.find((s) => s.id === selectedId);
    if (found) setForm(found);
    else if (sites[0]) {
      setSelectedId(sites[0].id);
      setForm(sites[0]);
    }
  }, [sites, selectedId]);

  const defaultSite = sites.find((s) => s.is_default) ?? sites[0] ?? null;

  const handleSelect = (id: string | "new") => {
    setMessage(null);
    setError(null);
    setSelectedId(id);
    if (id === "new") {
      setForm({
        ...EMPTY_SITE,
        name: "Nouveau site",
        min_useful_altitude_deg: defaultSite?.min_useful_altitude_deg ?? 20,
      });
    } else {
      const found = sites.find((s) => s.id === id);
      if (found) setForm(found);
    }
  };

  const handleSetDefaultSite = async (siteId: string) => {
    if (!siteId) return;
    setError(null);
    setMessage(null);
    try {
      const updated = await api.setDefaultSite(siteId);
      await onRefresh(true);
      setMessage(`« ${updated.name} » défini comme site et horizon par défaut.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de changer le site par défaut.");
    }
  };

  const handleSimplifyHorizon = () => {
    const before = form.horizon_points.length;
    const pts = simplifyHorizon(form.horizon_points, finesseDeg);
    setForm({ ...form, horizon_points: pts });
    setError(null);
    setMessage(`Horizon simplifié : ${before} → ${pts.length} points. Pense à enregistrer.`);
  };

  const handleCopyHorizonFrom = (sourceSiteId: string) => {
    const src = sites.find((s) => s.id === sourceSiteId);
    if (!src) return;
    setForm((prev) => ({
      ...prev,
      min_useful_altitude_deg: src.min_useful_altitude_deg,
      horizon_points: src.horizon_points.map((p) => ({ ...p })),
    }));
    setMessage(
      `Horizon copié depuis « ${src.name} » (${src.horizon_points.length} points). Pense à enregistrer.`,
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if (!Number.isFinite(form.latitude_deg) || !Number.isFinite(form.longitude_deg))
        throw new Error("Position du site manquante : recherchez une ville, choisissez sur la carte ou saisissez-la.");
      if (selectedId === "new") {
        const created = await api.createSite(form);
        await onRefresh(created.is_default);
        setSelectedId(created.id);
        setForm(created);
        setMessage("Site créé avec succès.");
      } else {
        const updated = await api.updateSite(selectedId, form);
        await onRefresh(updated.is_default);
        setForm(updated);
        setMessage("Site enregistré.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur d'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (selectedId === "new") return;
    if (!window.confirm(`Supprimer définitivement le site « ${form.name || selectedId} » et son horizon ?`)) {
      return;
    }
    setError(null);
    try {
      await api.deleteSite(selectedId);
      await onRefresh();
      setSelectedId("new");
      setForm({ ...EMPTY_SITE, name: "Nouveau site" });
      setMessage("Site supprimé.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de suppression.");
    }
  };

  const handleImportHorizon = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const res = await api.parseHorizonFile(file);
      setForm((prev) => ({ ...prev, horizon_points: res.points }));
      setMessage(`${res.points.length} points importés depuis ${file.name}. Pense à enregistrer.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fichier d'horizon invalide.");
    } finally {
      e.target.value = "";
    }
  };

  // Nouvelle position : le fuseau est recalculé par le serveur à l'enregistrement.
  const setPosition = (latitude: number, longitude: number, elevation?: number | null) =>
    setForm((prev) => ({
      ...prev,
      latitude_deg: latitude,
      longitude_deg: longitude,
      elevation_m: elevation ?? prev.elevation_m,
      timezone: "",
    }));

  const handleLocate = () => {
    if (!navigator.geolocation) {
      setError("La géolocalisation n'est pas disponible dans ce navigateur.");
      return;
    }
    setError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude, altitude } = pos.coords;
        setPosition(
          Math.round(latitude * 10_000) / 10_000,
          Math.round(longitude * 10_000) / 10_000,
          altitude === null ? null : Math.round(altitude),
        );
        setMessage("Position GPS reprise. Pense à enregistrer.");
      },
      (err) => {
        setLocating(false);
        setError(`Position introuvable : ${err.message || "accès refusé"}.`);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  const handleCitySearch = async () => {
    const q = cityQuery.trim();
    if (!q) return;
    setError(null);
    setSearching(true);
    try {
      setCityResults(await api.geocode(q));
    } catch (err) {
      setCityResults(null);
      setError(err instanceof Error ? err.message : "Recherche de ville impossible.");
    } finally {
      setSearching(false);
    }
  };

  const handlePickCity = (r: GeocodeResult) => {
    setPosition(r.latitude_deg, r.longitude_deg, r.elevation_m);
    setForm((prev) => ({
      ...prev,
      name: !prev.name.trim() || prev.name === "Nouveau site" ? r.name : prev.name,
    }));
    setCityResults(null);
    setMessage(`Position de ${r.name} reprise. Pense à enregistrer.`);
  };

  const updatePoint = (idx: number, field: keyof HorizonPoint, val: number) => {
    const next = form.horizon_points.map((p, i) => (i === idx ? { ...p, [field]: val } : p));
    setForm({ ...form, horizon_points: next });
  };

  const handleExportConfig = async () => {
    setError(null);
    try {
      await api.exportConfig();
      setMessage("Configuration exportée : copie le fichier sur l'autre appareil.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export impossible.");
    }
  };

  const handleChooseConfigFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setMessage(null);
    try {
      const text = await file.text();
      setPendingImport({ text, report: await api.importConfig(text, true) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fichier illisible.");
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    try {
      await api.importConfig(pendingImport.text, false);
      setPendingImport(null);
      await Promise.all([onRefresh(true), onRefreshRigs()]);
      setMessage("Configuration importée.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import impossible.");
    }
  };

  const importLines = pendingImport ? describeImportReport(pendingImport.report) : [];

  return (
    <div className="split-layout">
      <div className="card col">
        <div className="card-header">
          <h2 className="card-title">Mes sites d'observation</h2>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => handleSelect("new")}>
            + Nouveau
          </button>
        </div>

        {sites.length > 0 && (
          <label className="field">
            Site / horizon par défaut
            <select
              value={defaultSite?.id ?? ""}
              onChange={(e) => void handleSetDefaultSite(e.target.value)}
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.horizon_points.length} pts)
                </option>
              ))}
            </select>
          </label>
        )}

        {sites.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`list-item ${selectedId === s.id ? "active" : ""}`}
            onClick={() => handleSelect(s.id)}
          >
            <div>
              <strong>{s.name}</strong>
              <div className="muted mono">
                {s.latitude_deg.toFixed(3)}°, {s.longitude_deg.toFixed(3)}° · Bortle {s.bortle_class}
              </div>
            </div>
            {s.is_default && <span className="badge badge-accent">Défaut</span>}
          </button>
        ))}

        <div className="col" style={{ marginTop: "1rem", gap: "0.5rem" }}>
          <strong>Échanger la configuration</strong>
          <span className="muted">
            Sites, horizons et matériel, vers ou depuis un autre AstroPlan (téléphone, autre PC).
          </span>
          <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-sm" onClick={() => void handleExportConfig()}>
              Exporter…
            </button>
            <label className="btn btn-sm">
              Importer…
              <input
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  void handleChooseConfigFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {pendingImport && (
            <div className="alert col" style={{ gap: "0.4rem" }}>
              {importLines.length === 0 ? (
                <span>Rien à importer : tout est déjà identique.</span>
              ) : (
                <>
                  <span>Ce fichier va ajouter ou modifier (rien ne sera supprimé) :</span>
                  <ul style={{ margin: 0, paddingLeft: "1.2rem" }}>
                    {importLines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
              <div className="row" style={{ gap: "0.5rem" }}>
                {importLines.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void handleConfirmImport()}
                  >
                    Importer
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => setPendingImport(null)}>
                  {importLines.length > 0 ? "Annuler" : "Fermer"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <form className="col" onSubmit={(e) => void handleSave(e)}>
        {message && <div className="badge badge-success" style={{ padding: "0.5rem 0.8rem" }}>{message}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        <div className="card col">
          <div className="card-header">
            <h2 className="card-title">
              {selectedId === "new" ? "Créer un site" : `Configuration : ${form.name}`}
            </h2>
            <div className="row">
              {selectedId !== "new" && sites.length > 1 && (
                <button type="button" className="btn btn-sm btn-danger" onClick={() => void handleDelete()}>
                  Supprimer
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Enregistrement..." : "Enregistrer"}
              </button>
            </div>
          </div>

          <div className="grid-3">
            <label className="field">
              Nom du site
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="field">
              Latitude (° Nord positif)
              <NumberInput
                step="any"
                min={-90}
                max={90}
                required
                value={form.latitude_deg}
                onChange={(v) => setForm({ ...form, latitude_deg: v, timezone: "" })}
              />
            </label>
            <label className="field">
              Longitude (° Est positif)
              <NumberInput
                step="any"
                min={-180}
                max={180}
                required
                value={form.longitude_deg}
                onChange={(v) => setForm({ ...form, longitude_deg: v, timezone: "" })}
              />
            </label>
            <label className="field">
              Altitude du site (m)
              <NumberInput
                step="any"
                value={form.elevation_m}
                onChange={(v) => setForm({ ...form, elevation_m: v })}
              />
            </label>
            <label className="field">
              Classe de Bortle (1 noir → 9 urbain)
              <NumberInput
                min={1}
                max={9}
                value={form.bortle_class}
                onChange={(v) => setForm({ ...form, bortle_class: v })}
              />
            </label>
            <label className="field">
              Altitude minimale utile (°)
              <NumberInput
                min={0}
                max={80}
                value={form.min_useful_altitude_deg}
                onChange={(v) => setForm({ ...form, min_useful_altitude_deg: v })}
              />
            </label>
          </div>

          <div className="row" style={{ alignItems: "flex-end" }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={locating}
              onClick={handleLocate}
              style={{ minHeight: 38 }}
            >
              {locating ? "Localisation..." : "⌖ Ma position"}
            </button>
            <label className="field" style={{ flex: "1 1 220px" }}>
              Rechercher une ville
              <input
                placeholder="Ex: Saint-Véran, Lyon..."
                value={cityQuery}
                onChange={(e) => setCityQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleCitySearch();
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-sm"
              disabled={searching || !cityQuery.trim()}
              onClick={() => void handleCitySearch()}
              style={{ minHeight: 38 }}
            >
              {searching ? "Recherche..." : "Chercher"}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${showMap ? "btn-primary" : ""}`}
              onClick={() => setShowMap((v) => !v)}
              style={{ minHeight: 38 }}
            >
              {showMap ? "Masquer la carte" : "Choisir sur la carte"}
            </button>
          </div>

          {cityResults && (
            <div className="col" style={{ gap: "0.3rem" }}>
              {cityResults.length === 0 && <div className="muted">Aucune ville trouvée.</div>}
              {cityResults.map((r) => (
                <button
                  key={`${r.name}-${r.latitude_deg}-${r.longitude_deg}`}
                  type="button"
                  className="list-item city-result"
                  onClick={() => handlePickCity(r)}
                >
                  <span>
                    <strong>{r.name}</strong>
                    <span className="muted">
                      {[r.region, r.country].filter(Boolean).join(", ")
                        ? ` — ${[r.region, r.country].filter(Boolean).join(", ")}`
                        : ""}
                    </span>
                  </span>
                  <span className="muted mono">
                    {r.latitude_deg.toFixed(3)}°, {r.longitude_deg.toFixed(3)}°
                    {r.elevation_m !== null ? ` · ${Math.round(r.elevation_m)} m` : ""}
                  </span>
                </button>
              ))}
            </div>
          )}

          {showMap && (
            <SiteMap
              latitude={form.latitude_deg}
              longitude={form.longitude_deg}
              onPick={(lat, lon) => setPosition(lat, lon)}
            />
          )}

          <div className="col" style={{ gap: "0.35rem" }}>
            <span className="stat-label">Qualité du ciel</span>
            <div className="segmented" role="group" aria-label="Qualité du ciel">
              {SKY_CHOICES.map((c) => (
                <button
                  key={c.level}
                  type="button"
                  className={skyLevelForBortle(form.bortle_class) === c.level ? "active" : ""}
                  onClick={() => setForm({ ...form, bortle_class: c.bortle })}
                >
                  {SKY_LEVEL_LABELS[c.level]}
                </button>
              ))}
            </div>
            <span className="muted" style={{ fontSize: "0.82rem" }}>
              {SKY_CHOICES.find((c) => c.level === skyLevelForBortle(form.bortle_class))?.description}{" "}
              (Bortle {form.bortle_class}, réglable finement ci-dessus)
            </span>
          </div>

          <div className="row" style={{ justifyContent: "space-between", marginTop: "0.3rem" }}>
            <label className="row" style={{ fontSize: "0.86rem", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={form.is_default}
                onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
              />
              Définir comme site par défaut
            </label>
            <span className="muted mono">
              Fuseau horaire : {form.timezone || "détection automatique à l'enregistrement"}
            </span>
          </div>
        </div>

        <div className="card col">
          <div className="card-header">
            <h3 className="card-title">Masque d'occultation horizon (obstacles naturels)</h3>
            <div className="row">
              {sites.length > 0 && (
                <select
                  aria-label="Copier l'horizon d'un site"
                  value=""
                  onChange={(e) => handleCopyHorizonFrom(e.target.value)}
                  style={{ fontSize: "0.78rem", padding: "0.3rem 0.55rem" }}
                >
                  <option value="">Copier l'horizon d'un site…</option>
                  {sites
                    .filter((s) => s.id !== selectedId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.is_default ? " ★ défaut" : ""} ({s.horizon_points.length} pts)
                      </option>
                    ))}
                </select>
              )}
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setShowPanoModal(true)}
                title="Extraire automatiquement le masque d'horizon depuis une photo panoramique 360°"
              >
                Depuis photo 360°
              </button>
              <label
                className="btn btn-sm"
                style={{ cursor: "pointer" }}
                title="Fichier .hrz (Stellarium, N.I.N.A., KStars) ou relevé en tableur .csv / .xlsx : azimuts et hauteurs, en lignes ou en colonnes"
              >
                Importer horizon
                <input
                  type="file"
                  accept=".hrz,.txt,.csv,.xlsx"
                  style={{ display: "none" }}
                  onChange={(e) => void handleImportHorizon(e)}
                />
              </label>
              {selectedId !== "new" && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    api
                      .exportHrz(selectedId)
                      .catch((err: unknown) =>
                        setError(err instanceof Error ? err.message : "Export .hrz impossible."),
                      )
                  }
                >
                  Exporter .hrz
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setForm({ ...form, horizon_points: [] })}
              >
                Horizon plat (0°)
              </button>
              {form.horizon_points.length >= 3 && (
                <>
                  <select
                    aria-label="Finesse de simplification"
                    value={finesseDeg}
                    onChange={(e) => setFinesseDeg(Number(e.target.value))}
                    style={{ fontSize: "0.78rem", padding: "0.3rem 0.55rem" }}
                  >
                    <option value={0.8}>Haute précision (plus de points)</option>
                    <option value={1.5}>Équilibrée (recommandé)</option>
                    <option value={2.5}>Compacte (moins de points)</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleSimplifyHorizon}
                    title="Efface les petits pics isolés (tremblement, bruit) et retire les points superflus"
                  >
                    Simplifier
                  </button>
                </>
              )}
            </div>
          </div>

          <HorizonEditor
            points={form.horizon_points}
            minUsefulAltitudeDeg={form.min_useful_altitude_deg}
            onChange={(pts) => setForm({ ...form, horizon_points: pts })}
          />

          {form.horizon_points.length > 0 && (
            <CollapsibleSection
              title={`Tableau des points d'horizon (${form.horizon_points.length})`}
              storageKey="sites-horizon-table"
              defaultOpen={false}
              nested={true}
              summary={<span>Édition numérique azimut / hauteur</span>}
            >
              <div style={{ maxHeight: 220, overflowY: "auto" }}>
                <table className="data-table mono">
                  <thead>
                    <tr>
                      <th>Azimut (°)</th>
                      <th>Hauteur obstacle (°)</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {form.horizon_points.map((pt, idx) => (
                      <tr key={idx}>
                        <td>
                          <NumberInput
                            min={0}
                            max={359.999}
                            step="any"
                            style={{ width: 90 }}
                            value={pt.azimuth_deg}
                            onChange={(v) => updatePoint(idx, "azimuth_deg", v)}
                          />
                        </td>
                        <td>
                          <NumberInput
                            min={0}
                            max={90}
                            step="any"
                            style={{ width: 90 }}
                            value={pt.altitude_deg}
                            onChange={(v) => updatePoint(idx, "altitude_deg", v)}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() =>
                              setForm({
                                ...form,
                                horizon_points: form.horizon_points.filter((_, i) => i !== idx),
                              })
                            }
                          >
                            Supprimer
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>
          )}
        </div>
      </form>
      {showPanoModal && (
        <PanoramaHorizonModal
          onClose={() => setShowPanoModal(false)}
          onApply={(pts, summary) => {
            setForm((prev) => ({ ...prev, horizon_points: pts }));
            setMessage(summary);
            setShowPanoModal(false);
          }}
        />
      )}
    </div>
  );
}
