import { useEffect, useState } from "react";
import { api } from "../api/client";
import { HorizonEditor } from "../components/HorizonEditor";
import type { HorizonPoint, Site } from "../types/astro";

interface SitesPageProps {
  sites: Site[];
  onRefresh: () => Promise<void>;
}

const EMPTY_SITE: Site = {
  id: "",
  name: "",
  latitude_deg: 45.764,
  longitude_deg: 4.8357,
  elevation_m: 200,
  timezone: "",
  bortle_class: 5,
  min_useful_altitude_deg: 20,
  horizon_points: [],
  is_default: false,
};

export function SitesPage({ sites, onRefresh }: SitesPageProps) {
  const [selectedId, setSelectedId] = useState<string | "new">(sites[0]?.id ?? "new");
  const [form, setForm] = useState<Site>(sites[0] ?? EMPTY_SITE);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedId === "new") return;
    const found = sites.find((s) => s.id === selectedId);
    if (found) setForm(found);
    else if (sites[0]) {
      setSelectedId(sites[0].id);
      setForm(sites[0]);
    }
  }, [sites, selectedId]);

  const handleSelect = (id: string | "new") => {
    setMessage(null);
    setError(null);
    setSelectedId(id);
    if (id === "new") {
      setForm({ ...EMPTY_SITE, name: "Nouveau site" });
    } else {
      const found = sites.find((s) => s.id === id);
      if (found) setForm(found);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if (selectedId === "new") {
        const created = await api.createSite(form);
        await onRefresh();
        setSelectedId(created.id);
        setForm(created);
        setMessage("Site créé avec succès.");
      } else {
        const updated = await api.updateSite(selectedId, form);
        await onRefresh();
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

  const handleImportHrz = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const res = await api.parseHrz(text);
      setForm((prev) => ({ ...prev, horizon_points: res.points }));
      setMessage(`${res.points.length} points importés depuis ${file.name}. Pense à enregistrer.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fichier .hrz invalide.");
    } finally {
      e.target.value = "";
    }
  };

  const updatePoint = (idx: number, field: keyof HorizonPoint, val: number) => {
    const next = form.horizon_points.map((p, i) => (i === idx ? { ...p, [field]: val } : p));
    setForm({ ...form, horizon_points: next });
  };

  return (
    <div className="split-layout">
      <div className="card col">
        <div className="card-header">
          <h2 className="card-title">Mes sites d'observation</h2>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => handleSelect("new")}>
            + Nouveau
          </button>
        </div>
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
              <input
                type="number"
                step="0.0001"
                min={-90}
                max={90}
                required
                value={form.latitude_deg}
                onChange={(e) => setForm({ ...form, latitude_deg: Number(e.target.value), timezone: "" })}
              />
            </label>
            <label className="field">
              Longitude (° Est positif)
              <input
                type="number"
                step="0.0001"
                min={-180}
                max={180}
                required
                value={form.longitude_deg}
                onChange={(e) => setForm({ ...form, longitude_deg: Number(e.target.value), timezone: "" })}
              />
            </label>
            <label className="field">
              Altitude du site (m)
              <input
                type="number"
                step="10"
                value={form.elevation_m}
                onChange={(e) => setForm({ ...form, elevation_m: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              Classe de Bortle (1 noir → 9 urbain)
              <input
                type="number"
                min={1}
                max={9}
                value={form.bortle_class}
                onChange={(e) => setForm({ ...form, bortle_class: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              Altitude minimale utile (°)
              <input
                type="number"
                min={0}
                max={80}
                value={form.min_useful_altitude_deg}
                onChange={(e) => setForm({ ...form, min_useful_altitude_deg: Number(e.target.value) })}
              />
            </label>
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
              <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                Importer .hrz
                <input
                  type="file"
                  accept=".hrz,.txt"
                  style={{ display: "none" }}
                  onChange={(e) => void handleImportHrz(e)}
                />
              </label>
              {selectedId !== "new" && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void api.exportHrz(selectedId)}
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
            </div>
          </div>

          <HorizonEditor
            points={form.horizon_points}
            minUsefulAltitudeDeg={form.min_useful_altitude_deg}
            onChange={(pts) => setForm({ ...form, horizon_points: pts })}
          />

          {form.horizon_points.length > 0 && (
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
                    <tr key={`${idx}-${pt.azimuth_deg}`}>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={359}
                          step={1}
                          style={{ width: 90 }}
                          value={pt.azimuth_deg}
                          onChange={(e) => updatePoint(idx, "azimuth_deg", Number(e.target.value))}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={90}
                          step={1}
                          style={{ width: 90 }}
                          value={pt.altitude_deg}
                          onChange={(e) => updatePoint(idx, "altitude_deg", Number(e.target.value))}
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
          )}
        </div>
      </form>
    </div>
  );
}
