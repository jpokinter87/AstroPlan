import { useState } from "react";
import { Geolocation } from "@capacitor/geolocation";
import { api } from "@shared/api/client";
import { NumberInput } from "@shared/components/NumberInput";
import type { GeocodeResult, HorizonPoint, Site } from "@shared/types/astro";
import { simplifyHorizon } from "@shared/utils/horizonSimplify";
import { SKY_CHOICES, SKY_LEVEL_LABELS, skyLevelForBortle } from "@shared/utils/format";
import { HorizonChart } from "./HorizonChart";
import { HorizonSight, type SightResult } from "./sight/HorizonSight";
import { mergeHorizon } from "./sight/sweep";
import { Chips } from "../../shell/Chips";
import { SubHeader } from "./SubHeader";

/** Tolérances de simplification (°), mêmes valeurs que le panorama du PC. */
const FINESSES = [
  [0.8, "Fine"],
  [1.5, "Équilibrée"],
  [2.5, "Compacte"],
] as const;

type Note = { kind: "ok" | "error"; text: string } | null;

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

/**
 * Nouveau site : sans coordonnées (à donner par le GPS ou une ville avant d'enregistrer) et sans
 * horizon (celui d'un autre lieu serait faux) ; plancher repris du site par défaut.
 */
function newSite(defaultSite: Site | undefined): Site {
  return {
    id: "",
    name: "Nouveau site",
    latitude_deg: Number.NaN,
    longitude_deg: Number.NaN,
    elevation_m: 200,
    timezone: "",
    bortle_class: 5,
    min_useful_altitude_deg: defaultSite?.min_useful_altitude_deg ?? 20,
    horizon_points: [],
    is_default: false,
  };
}

export function SiteEditor(props: {
  sites: Site[];
  siteId: string; // vide : création
  onSaved: (site: Site) => Promise<void>;
  onDeleted: () => Promise<void>;
  onBack: () => void;
}) {
  const isNew = props.siteId === "";
  const [form, setForm] = useState<Site>(
    () =>
      props.sites.find((s) => s.id === props.siteId) ??
      newSite(props.sites.find((s) => s.is_default)),
  );
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState<"save" | "locate" | "search" | "import" | null>(null);
  const [cityQuery, setCityQuery] = useState("");
  const [cities, setCities] = useState<GeocodeResult[] | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sightOpen, setSightOpen] = useState(false);
  const [finesseDeg, setFinesseDeg] = useState(1.5);

  const set = (patch: Partial<Site>) => setForm((f) => ({ ...f, ...patch }));
  // Nouvelle position : le fuseau est recalculé par le moteur à l'enregistrement.
  const setPosition = (lat: number, lon: number, elevation?: number | null) =>
    setForm((f) => ({
      ...f,
      latitude_deg: lat,
      longitude_deg: lon,
      elevation_m: elevation ?? f.elevation_m,
      timezone: "",
    }));

  const run = async (kind: NonNullable<typeof busy>, task: () => Promise<void>, fallback: string) => {
    setBusy(kind);
    setNote(null);
    try {
      await task();
    } catch (err) {
      setNote({ kind: "error", text: errorText(err, fallback) });
    } finally {
      setBusy(null);
    }
  };

  const locate = () =>
    run(
      "locate",
      async () => {
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 20_000 });
        const { latitude, longitude, altitude } = pos.coords;
        setPosition(
          Math.round(latitude * 10_000) / 10_000,
          Math.round(longitude * 10_000) / 10_000,
          altitude == null ? null : Math.round(altitude),
        );
        setNote({ kind: "ok", text: "Position GPS reprise. Pensez à enregistrer." });
      },
      "Position introuvable (localisation refusée ou désactivée).",
    );

  const searchCity = () =>
    run(
      "search",
      async () => {
        setCities(await api.geocode(cityQuery.trim()));
      },
      "Recherche de ville impossible (réseau ?).",
    );

  const pickCity = (r: GeocodeResult) => {
    setPosition(r.latitude_deg, r.longitude_deg, r.elevation_m);
    setForm((f) => ({ ...f, name: !f.name.trim() || f.name === "Nouveau site" ? r.name : f.name }));
    setCities(null);
    setNote({ kind: "ok", text: `Position de ${r.name} reprise. Pensez à enregistrer.` });
  };

  const importHorizon = (file: File) =>
    run(
      "import",
      async () => {
        const res = await api.parseHorizonFile(file);
        set({ horizon_points: res.points });
        setNote({
          kind: "ok",
          text: `${res.points.length} points importés de ${file.name}. Pensez à enregistrer.`,
        });
      },
      "Fichier d'horizon illisible.",
    );

  const copyHorizonFrom = (src: Site) => {
    set({
      min_useful_altitude_deg: src.min_useful_altitude_deg,
      horizon_points: src.horizon_points.map((p) => ({ ...p })),
    });
    setCopyOpen(false);
    setNote({
      kind: "ok",
      text: `Horizon copié de « ${src.name} » (${src.horizon_points.length} points). Pensez à enregistrer.`,
    });
  };

  const save = () =>
    run(
      "save",
      async () => {
        if (!Number.isFinite(form.latitude_deg) || !Number.isFinite(form.longitude_deg))
          throw new Error("Position du site manquante : « Ma position (GPS) » ou recherchez une ville.");
        const saved = isNew ? await api.createSite(form) : await api.updateSite(form.id, form);
        setForm(saved);
        await props.onSaved(saved);
        setNote({ kind: "ok", text: isNew ? "Site créé." : "Site enregistré." });
      },
      "Enregistrement impossible.",
    );

  const remove = () =>
    run(
      "save",
      async () => {
        await api.deleteSite(form.id);
        await props.onDeleted();
      },
      "Suppression impossible.",
    );

  const applySight = (result: SightResult) => {
    setSightOpen(false);
    setForm((f) => ({
      ...f,
      horizon_points: mergeHorizon(f.horizon_points, result.points, result.coveredDegrees),
    }));
    if (result.position) setPosition(result.position.latDeg, result.position.lonDeg, result.position.elevationM);
    setNote({
      kind: "ok",
      text: `Horizon relevé (${result.points.length} points)${
        result.position ? ", position GPS reprise" : ""
      }. Vérifiez-le puis enregistrez.`,
    });
  };

  const simplify = () => {
    const before = form.horizon_points.length;
    const pts = simplifyHorizon(form.horizon_points, finesseDeg);
    set({ horizon_points: pts });
    setNote({ kind: "ok", text: `Horizon simplifié : ${before} → ${pts.length} points. Pensez à enregistrer.` });
  };

  const updatePoint = (idx: number, patch: Partial<HorizonPoint>) =>
    set({ horizon_points: form.horizon_points.map((p, i) => (i === idx ? { ...p, ...patch } : p)) });

  const sky = skyLevelForBortle(form.bortle_class);
  const others = props.sites.filter((s) => s.id !== form.id);

  return (
    <section className="m-page m-form">
      <SubHeader title={isNew ? "Nouveau site" : form.name || "Site"} onBack={props.onBack} />

      <label className="m-field">
        Nom
        <input className="m-input" value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </label>

      <h2 className="m-section-title">Position</h2>
      <button type="button" className="m-btn" disabled={busy !== null} onClick={() => void locate()}>
        {busy === "locate" ? "Localisation…" : "⌖ Ma position (GPS)"}
      </button>
      <div className="m-row">
        <input
          className="m-input m-grow"
          placeholder="Rechercher une ville"
          value={cityQuery}
          enterKeyHint="search"
          onChange={(e) => setCityQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && cityQuery.trim() && void searchCity()}
        />
        <button
          type="button"
          className="m-btn"
          disabled={busy !== null || !cityQuery.trim()}
          onClick={() => void searchCity()}
        >
          {busy === "search" ? "…" : "Chercher"}
        </button>
      </div>
      {cities && (
        <ul className="m-list">
          {cities.length === 0 && <li className="m-muted">Aucune ville trouvée.</li>}
          {cities.map((r) => (
            <li key={`${r.name}-${r.latitude_deg}-${r.longitude_deg}`}>
              <button type="button" className="m-list-item" onClick={() => pickCity(r)}>
                <strong>{r.name}</strong>
                <span className="m-muted">{[r.region, r.country].filter(Boolean).join(", ")}</span>
                <span className="m-muted">
                  {r.latitude_deg.toFixed(3)}°, {r.longitude_deg.toFixed(3)}°
                  {r.elevation_m !== null ? ` · ${Math.round(r.elevation_m)} m` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="m-grid-3">
        <label className="m-field">
          Latitude (°)
          <NumberInput
            className="m-input"
            inputMode="decimal"
            step="any"
            min={-90}
            max={90}
            value={form.latitude_deg}
            onChange={(v) => set({ latitude_deg: v, timezone: "" })}
          />
        </label>
        <label className="m-field">
          Longitude (°)
          <NumberInput
            className="m-input"
            inputMode="decimal"
            step="any"
            min={-180}
            max={180}
            value={form.longitude_deg}
            onChange={(v) => set({ longitude_deg: v, timezone: "" })}
          />
        </label>
        <label className="m-field">
          Altitude (m)
          <NumberInput
            className="m-input"
            inputMode="decimal"
            step="any"
            value={form.elevation_m}
            onChange={(v) => set({ elevation_m: v })}
          />
        </label>
      </div>
      <p className="m-muted">Fuseau horaire : {form.timezone || "détecté à l'enregistrement"}</p>

      <h2 className="m-section-title">Qualité du ciel</h2>
      <div className="m-segmented" role="group" aria-label="Qualité du ciel">
        {SKY_CHOICES.map((c) => (
          <button
            key={c.level}
            type="button"
            aria-pressed={sky === c.level}
            onClick={() => set({ bortle_class: c.bortle })}
          >
            {SKY_LEVEL_LABELS[c.level]}
          </button>
        ))}
      </div>
      <div className="m-row">
        <span className="m-muted m-grow">{SKY_CHOICES.find((c) => c.level === sky)?.description}</span>
        <label className="m-field m-narrow">
          Bortle
          <NumberInput
            className="m-input"
            inputMode="numeric"
            min={1}
            max={9}
            value={form.bortle_class}
            onChange={(v) => set({ bortle_class: v })}
          />
        </label>
      </div>

      <h2 className="m-section-title">Horizon</h2>
      <label className="m-field">
        Hauteur minimale utile (°), tracée en pointillés
        <NumberInput
          className="m-input"
          inputMode="numeric"
          min={0}
          max={80}
          value={form.min_useful_altitude_deg}
          onChange={(v) => set({ min_useful_altitude_deg: v })}
        />
      </label>
      <HorizonChart
        points={form.horizon_points}
        floorDeg={form.min_useful_altitude_deg}
        onChange={(pts) => set({ horizon_points: pts })}
      />
      <div className="m-row m-wrap">
        <button type="button" className="m-btn" onClick={() => setSightOpen(true)}>
          Relever au viseur
        </button>
        <label className="m-btn m-file">
          {busy === "import" ? "Lecture…" : "Importer un fichier"}
          <input
            type="file"
            accept=".hrz,.txt,.csv,.xlsx"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void importHorizon(file);
            }}
          />
        </label>
        {others.length > 0 && (
          <button type="button" className="m-btn" onClick={() => setCopyOpen((v) => !v)}>
            Copier d'un site…
          </button>
        )}
        <button type="button" className="m-btn" onClick={() => set({ horizon_points: [] })}>
          Horizon plat
        </button>
      </div>
      <p className="m-muted">Fichiers .hrz (Stellarium, N.I.N.A.), .csv ou .xlsx.</p>
      {form.horizon_points.length >= 3 && (
        <>
          <Chips
            label="Simplifier l'horizon (moins de points)"
            options={FINESSES}
            value={finesseDeg}
            onPick={setFinesseDeg}
          />
          <button type="button" className="m-btn" onClick={simplify}>
            Simplifier
          </button>
        </>
      )}
      {copyOpen && (
        <ul className="m-list">
          {others.map((s) => (
            <li key={s.id}>
              <button type="button" className="m-list-item" onClick={() => copyHorizonFrom(s)}>
                <strong>{s.name}</strong>
                <span className="m-muted">{s.horizon_points.length} points</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {form.horizon_points.length > 0 && (
        <details className="m-details">
          <summary>Tableau des points ({form.horizon_points.length})</summary>
          <table className="m-table">
            <thead>
              <tr>
                <th>Azimut (°)</th>
                <th>Hauteur (°)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {form.horizon_points.map((p, i) => (
                <tr key={`${i}-${p.azimuth_deg}`}>
                  <td>
                    <NumberInput
                      className="m-input"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      max={359.999}
                      value={p.azimuth_deg}
                      onChange={(v) => updatePoint(i, { azimuth_deg: v })}
                    />
                  </td>
                  <td>
                    <NumberInput
                      className="m-input"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      max={90}
                      value={p.altitude_deg}
                      onChange={(v) => updatePoint(i, { altitude_deg: v })}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="m-btn"
                      aria-label={`Supprimer le point ${p.azimuth_deg}°`}
                      onClick={() =>
                        set({ horizon_points: form.horizon_points.filter((_, j) => j !== i) })
                      }
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      <label className="m-check">
        <input
          type="checkbox"
          checked={form.is_default}
          onChange={(e) => set({ is_default: e.target.checked })}
        />
        Site par défaut
      </label>

      {note && (
        <p className={note.kind === "error" ? "m-note m-note-error" : "m-note"} role="status">
          {note.text}
        </p>
      )}
      <button
        type="button"
        className="m-btn m-btn-primary"
        disabled={busy !== null || !form.name.trim()}
        onClick={() => void save()}
      >
        {busy === "save" ? "Enregistrement…" : "Enregistrer"}
      </button>
      {!isNew && props.sites.length > 1 && (
        <div className="m-row">
          {confirmDelete ? (
            <>
              <button type="button" className="m-btn m-btn-danger" onClick={() => void remove()}>
                Confirmer la suppression
              </button>
              <button type="button" className="m-btn" onClick={() => setConfirmDelete(false)}>
                Annuler
              </button>
            </>
          ) : (
            <button type="button" className="m-btn" onClick={() => setConfirmDelete(true)}>
              Supprimer ce site…
            </button>
          )}
        </div>
      )}
      {sightOpen && (
        <HorizonSight
          latDeg={form.latitude_deg}
          lonDeg={form.longitude_deg}
          onDone={applySight}
          onCancel={() => setSightOpen(false)}
        />
      )}
    </section>
  );
}
