import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { NumberInput } from "../components/NumberInput";
import type { FilterCode, PresetsResponse, Rig, RigWithOptics } from "../types/astro";
import {
  applyCameraPreset as applyCamera,
  applySmartPreset as applySmart,
  applyTelescopePreset as applyTelescope,
  NEW_RIG_NAME,
} from "../utils/rigPresets";

interface RigsPageProps {
  rigs: RigWithOptics[];
  activeRigId: string;
  presets: PresetsResponse | null;
  onSelectActiveRig: (rigId: string) => void;
  onRefresh: (selectRigId?: string) => Promise<void>;
}

export const EMPTY_RIG: Rig = {
  id: "",
  name: "",
  category: "refractor",
  focal_length_mm: 400,
  aperture_mm: 80,
  reducer_factor: 1.0,
  camera_name: "ZWO ASI533MC Pro",
  sensor_width_mm: 11.31,
  sensor_height_mm: 11.31,
  pixel_size_um: 3.76,
  sensor_type: "OSC",
  allow_camera_rotation: true,
  owned_filters: ["UV_IR_CUT", "DUAL_HA_OIII"],
  mosaic_overlap_pct: 15,
  max_mosaic_panels: 4,
  max_wind_kmh: null,
  is_default: false,
};

export function RigsPage({
  rigs,
  activeRigId,
  presets,
  onSelectActiveRig,
  onRefresh,
}: RigsPageProps) {
  const initialRig = rigs.find((r) => r.rig.id === activeRigId) ?? rigs[0];
  const [selectedId, setSelectedId] = useState<string | "new">(initialRig?.rig.id ?? "new");
  const [form, setForm] = useState<Rig>(initialRig?.rig ?? EMPTY_RIG);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedId === "new") return;
    const found = rigs.find((r) => r.rig.id === selectedId);
    if (found) setForm(found.rig);
    else if (rigs[0]) {
      setSelectedId(rigs[0].rig.id);
      setForm(rigs[0].rig);
    }
  }, [rigs, selectedId]);

  // Calcul optique temps réel identique au backend
  const liveOptics = useMemo(() => {
    const fl = Math.max(1, form.focal_length_mm * form.reducer_factor);
    const ap = Math.max(1, form.aperture_mm);
    const fRatio = fl / ap;
    const fovW = (2 * Math.atan(form.sensor_width_mm / (2 * fl)) * 180) / Math.PI;
    const fovH = (2 * Math.atan(form.sensor_height_mm / (2 * fl)) * 180) / Math.PI;
    const scale = (206.2648 * form.pixel_size_um) / fl;
    return { fl, fRatio, fovW, fovH, scale };
  }, [form]);

  const handleSelect = (id: string | "new") => {
    setMessage(null);
    setError(null);
    setSelectedId(id);
    if (id === "new") setForm({ ...EMPTY_RIG, name: NEW_RIG_NAME });
    else {
      const found = rigs.find((r) => r.rig.id === id);
      if (found) {
        setForm(found.rig);
        onSelectActiveRig(found.rig.id);
      }
    }
  };

  const applyTelescopePreset = (id: string) => {
    const p = presets?.telescopes.find((t) => t.id === id);
    if (p) setForm((prev) => applyTelescope(prev, p));
  };

  const applyCameraPreset = (id: string) => {
    const p = presets?.cameras.find((c) => c.id === id);
    if (p) setForm((prev) => applyCamera(prev, p));
  };

  const applySmartPreset = (id: string) => {
    const p = presets?.smart_telescopes.find((s) => s.id === id);
    if (p) setForm((prev) => applySmart(prev, p));
  };

  const toggleFilter = (code: FilterCode) => {
    const has = form.owned_filters.includes(code);
    setForm({
      ...form,
      owned_filters: has
        ? form.owned_filters.filter((f) => f !== code)
        : [...form.owned_filters, code],
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if (selectedId === "new") {
        const res = await api.createRig(form);
        await onRefresh(res.rig.id);
        setSelectedId(res.rig.id);
        setForm(res.rig);
        setMessage("Rig créé et activé.");
      } else {
        const res = await api.updateRig(selectedId, form);
        await onRefresh(res.rig.id);
        setForm(res.rig);
        setMessage("Rig enregistré et activé.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur d'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (selectedId === "new") return;
    if (!window.confirm(`Supprimer définitivement le matériel « ${form.name || selectedId} » ?`)) {
      return;
    }
    setError(null);
    try {
      await api.deleteRig(selectedId);
      await onRefresh();
      setSelectedId("new");
      setForm({ ...EMPTY_RIG, name: NEW_RIG_NAME });
      setMessage("Rig supprimé.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de suppression.");
    }
  };

  return (
    <div className="split-layout">
      <div className="card col">
        <div className="card-header">
          <h2 className="card-title">Mes configurations (Rigs)</h2>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => handleSelect("new")}>
            + Nouveau
          </button>
        </div>
        {rigs.map(({ rig, optics }) => (
          <button
            key={rig.id}
            type="button"
            className={`list-item ${selectedId === rig.id ? "active" : ""}`}
            onClick={() => handleSelect(rig.id)}
          >
            <div>
              <strong>{rig.name}</strong>
              <div className="muted mono">
                {optics.effective_focal_length_mm.toFixed(0)} mm · f/{optics.f_ratio.toFixed(1)} ·{" "}
                {optics.fov_width_deg.toFixed(2)}°×{optics.fov_height_deg.toFixed(2)}° ·{" "}
                {rig.sensor_type}
                {rig.max_wind_kmh != null ? ` · Vent ≤ ${Math.round(rig.max_wind_kmh)} km/h` : ""}
              </div>
            </div>
            <div className="row" style={{ gap: "0.3rem" }}>
              {rig.id === activeRigId && <span className="badge badge-success">Actif</span>}
              {rig.is_default && <span className="badge badge-accent">Défaut</span>}
            </div>
          </button>
        ))}
      </div>

      <form className="col" onSubmit={(e) => void handleSave(e)}>
        {message && <div className="badge badge-success" style={{ padding: "0.5rem 0.8rem" }}>{message}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        {/* Aperçu optique temps réel */}
        <div className="grid-4">
          <div className="stat-box">
            <div className="stat-label">Focale effective</div>
            <div className="stat-value mono">{liveOptics.fl.toFixed(0)} mm</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Rapport F/D</div>
            <div className="stat-value mono">f/{liveOptics.fRatio.toFixed(1)}</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Champ de vision (FOV)</div>
            <div className="stat-value mono">
              {liveOptics.fovW.toFixed(2)}° × {liveOptics.fovH.toFixed(2)}°
            </div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Échantillonnage</div>
            <div className="stat-value mono">{liveOptics.scale.toFixed(2)}"/px</div>
          </div>
        </div>

        {/* Sélecteurs de préréglages */}
        {presets && (
          <div className="card col">
            <div className="card-title">Préréglages rapides (modifiables ensuite)</div>
            <div className="grid-3">
              <label className="field">
                Télescope / Lunette
                <select defaultValue="" onChange={(e) => applyTelescopePreset(e.target.value)}>
                  <option value="">— Choisir une optique —</option>
                  {presets.telescopes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Caméra / APN
                <select defaultValue="" onChange={(e) => applyCameraPreset(e.target.value)}>
                  <option value="">— Choisir un capteur —</option>
                  {presets.cameras.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Télescope intelligent (tout-en-un)
                <select defaultValue="" onChange={(e) => applySmartPreset(e.target.value)}>
                  <option value="">— Seestar / Dwarf / Vespera —</option>
                  {presets.smart_telescopes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}

        {/* Formulaire détaillé */}
        <div className="card col">
          <div className="card-header">
            <h2 className="card-title">Paramètres optiques, capteur & mosaïque</h2>
            <div className="row">
              {selectedId !== "new" && rigs.length > 1 && (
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
              Nom du rig
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="field">
              Catégorie d'instrument
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({ ...form, category: e.target.value as Rig["category"] })
                }
              >
                <option value="refractor">Lunette apochromatique</option>
                <option value="newtonian">Télescope Newton</option>
                <option value="sct">Schmidt-Cassegrain / Maksutov</option>
                <option value="lens">Objectif photo</option>
                <option value="smart_telescope">Smartscope (sans retournement méridien)</option>
                <option value="other">Autre</option>
              </select>
            </label>
            <label className="field">
              Focale native (mm)
              <NumberInput
                step="any"
                min={10}
                required
                value={form.focal_length_mm}
                onChange={(v) => setForm({ ...form, focal_length_mm: v })}
              />
            </label>
            <label className="field">
              Diamètre / Ouverture (mm)
              <NumberInput
                step="any"
                min={10}
                required
                value={form.aperture_mm}
                onChange={(v) => setForm({ ...form, aperture_mm: v })}
              />
            </label>
            <label className="field">
              Réducteur / Barlow (ex. 0.8 ou 1.0)
              <NumberInput
                step="0.01"
                min={0.2}
                max={5}
                value={form.reducer_factor}
                onChange={(v) => setForm({ ...form, reducer_factor: v })}
              />
            </label>
            <label className="field">
              Nom de la caméra / APN
              <input
                value={form.camera_name}
                onChange={(e) => setForm({ ...form, camera_name: e.target.value })}
              />
            </label>
            <label className="field">
              Type de capteur
              <select
                value={form.sensor_type}
                onChange={(e) =>
                  setForm({ ...form, sensor_type: e.target.value as Rig["sensor_type"] })
                }
              >
                <option value="OSC">Couleur (OSC / APN)</option>
                <option value="MONO">Monochrome (roue à filtres)</option>
              </select>
            </label>
            <label className="field">
              Largeur capteur (mm)
              <NumberInput
                step="0.01"
                min={1}
                required
                value={form.sensor_width_mm}
                onChange={(v) => setForm({ ...form, sensor_width_mm: v })}
              />
            </label>
            <label className="field">
              Hauteur capteur (mm)
              <NumberInput
                step="0.01"
                min={1}
                required
                value={form.sensor_height_mm}
                onChange={(v) => setForm({ ...form, sensor_height_mm: v })}
              />
            </label>
            <label className="field">
              Taille de pixel (µm)
              <NumberInput
                step="0.01"
                min={0.5}
                required
                value={form.pixel_size_um}
                onChange={(v) => setForm({ ...form, pixel_size_um: v })}
              />
            </label>
            <label className="field">
              Recouvrement mosaïque (%)
              <NumberInput
                min={5}
                max={40}
                value={form.mosaic_overlap_pct}
                onChange={(v) => setForm({ ...form, mosaic_overlap_pct: v })}
              />
            </label>
            <label className="field">
              Max panneaux mosaïque
              <NumberInput
                min={1}
                max={9}
                value={form.max_mosaic_panels}
                onChange={(v) => setForm({ ...form, max_mosaic_panels: v })}
              />
            </label>
            <label
              className="field"
              title="Seuil d'alerte vent/rafales dans la météo nocturne (ex. 15–20 km/h Newton/SCT, 25–30 km/h lunette ; vide = seuils génériques)"
            >
              Vent / rafales max (km/h, optionnel)
              <input
                type="number"
                min={5}
                max={120}
                step={1}
                placeholder="Auto (30)"
                value={form.max_wind_kmh ?? ""}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    setForm({ ...form, max_wind_kmh: null });
                    return;
                  }
                  const parsed = Number(raw);
                  if (Number.isFinite(parsed)) {
                    setForm({ ...form, max_wind_kmh: parsed });
                  }
                }}
              />
            </label>
            <div className="col" style={{ justifyContent: "center" }}>
              <label className="row" style={{ fontSize: "0.85rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={form.allow_camera_rotation}
                  onChange={(e) => setForm({ ...form, allow_camera_rotation: e.target.checked })}
                />
                Rotation capteur possible (rotateur / cadrage libre)
              </label>
              <label className="row" style={{ fontSize: "0.85rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={form.is_default}
                  onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                />
                Rig par défaut
              </label>
            </div>
          </div>

          <div className="col" style={{ marginTop: "0.5rem" }}>
            <div className="card-title" style={{ fontSize: "0.92rem" }}>
              Filtres possédés (utilisés pour les recommandations)
            </div>
            <div className="checkbox-grid">
              {(presets?.filters ?? []).map((f) => (
                <label key={f.code} className="checkbox-pill">
                  <input
                    type="checkbox"
                    checked={form.owned_filters.includes(f.code)}
                    onChange={() => toggleFilter(f.code)}
                  />
                  <span>{f.label_fr}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
