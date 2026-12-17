import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import { NumberInput } from "@shared/components/NumberInput";
import { EMPTY_RIG } from "@shared/pages/RigsPage";
import type { FilterCode, OpticsSummary, PresetsResponse, Rig, RigWithOptics } from "@shared/types/astro";
import {
  applyCameraPreset,
  applySmartPreset,
  applyTelescopePreset,
  NEW_RIG_NAME,
} from "@shared/utils/rigPresets";
import { SubHeader } from "./SubHeader";

type Note = { kind: "ok" | "error"; text: string } | null;
type PresetKind = "smart" | "scope" | "camera";

const CATEGORIES: ReadonlyArray<readonly [Rig["category"], string]> = [
  ["refractor", "Lunette"],
  ["newtonian", "Newton"],
  ["sct", "SCT / Maksutov"],
  ["lens", "Objectif photo"],
  ["smart_telescope", "Smartscope"],
  ["other", "Autre"],
];

const PRESET_BUTTONS: ReadonlyArray<readonly [PresetKind, string]> = [
  ["smart", "Smartscope…"],
  ["scope", "Optique…"],
  ["camera", "Caméra…"],
];

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

export function RigEditor(props: {
  rigs: RigWithOptics[];
  rigId: string; // vide : création
  onSaved: (rig: Rig) => Promise<void>;
  onDeleted: () => Promise<void>;
  onBack: () => void;
}) {
  const isNew = props.rigId === "";
  const [form, setForm] = useState<Rig>(
    () => props.rigs.find((r) => r.rig.id === props.rigId)?.rig ?? { ...EMPTY_RIG, name: NEW_RIG_NAME },
  );
  const [optics, setOptics] = useState<OpticsSummary | null>(
    () => props.rigs.find((r) => r.rig.id === props.rigId)?.optics ?? null,
  );
  const [presets, setPresets] = useState<PresetsResponse | null>(null);
  const [picking, setPicking] = useState<PresetKind | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    api
      .getPresets()
      .then(setPresets)
      .catch((err: unknown) =>
        setNote({ kind: "error", text: errorText(err, "Préréglages indisponibles.") }),
      );
  }, []);

  // Champ calculé par le moteur, comme à l'enregistrement ; la dernière valeur reste affichée
  // tant qu'une saisie est incomplète.
  useEffect(() => {
    const timer = setTimeout(() => {
      api.previewOptics(form).then(setOptics, () => undefined);
    }, 300);
    return () => clearTimeout(timer);
  }, [form]);

  const set = (patch: Partial<Rig>) => setForm((f) => ({ ...f, ...patch }));

  const toggleFilter = (code: FilterCode) =>
    setForm((f) => ({
      ...f,
      owned_filters: f.owned_filters.includes(code)
        ? f.owned_filters.filter((c) => c !== code)
        : [...f.owned_filters, code],
    }));

  const pickPreset = (apply: (rig: Rig) => Rig, name: string) => {
    setForm(apply);
    setPicking(null);
    setNote({ kind: "ok", text: `Préréglage « ${name} » appliqué. Pensez à enregistrer.` });
  };

  const run = async (task: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setNote(null);
    try {
      await task();
    } catch (err) {
      setNote({ kind: "error", text: errorText(err, fallback) });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      const saved = isNew ? await api.createRig(form) : await api.updateRig(form.id, form);
      setForm(saved.rig);
      setOptics(saved.optics);
      await props.onSaved(saved.rig);
      setNote({ kind: "ok", text: isNew ? "Matériel créé." : "Matériel enregistré." });
    }, "Enregistrement impossible.");

  const remove = () =>
    run(async () => {
      await api.deleteRig(form.id);
      await props.onDeleted();
    }, "Suppression impossible.");

  const presetItems =
    presets === null || picking === null
      ? []
      : picking === "smart"
        ? presets.smart_telescopes.map((p) => ({ id: p.id, name: p.name, apply: (r: Rig) => applySmartPreset(r, p) }))
        : picking === "scope"
          ? presets.telescopes.map((p) => ({ id: p.id, name: p.name, apply: (r: Rig) => applyTelescopePreset(r, p) }))
          : presets.cameras.map((p) => ({ id: p.id, name: p.name, apply: (r: Rig) => applyCameraPreset(r, p) }));

  const num = (
    label: string,
    key: "focal_length_mm" | "aperture_mm" | "reducer_factor" | "sensor_width_mm" | "sensor_height_mm" | "pixel_size_um" | "mosaic_overlap_pct" | "max_mosaic_panels",
    attrs: { step?: string; min?: number; max?: number },
  ) => (
    <label className="m-field">
      {label}
      <NumberInput
        className="m-input"
        inputMode="decimal"
        step={attrs.step ?? "any"}
        min={attrs.min}
        max={attrs.max}
        value={form[key]}
        onChange={(v) => set({ [key]: v })}
      />
    </label>
  );

  return (
    <section className="m-page m-form">
      <SubHeader title={isNew ? "Nouveau matériel" : form.name || "Matériel"} onBack={props.onBack} />

      {optics && (
        <div className="m-optics" aria-live="polite">
          <span>
            <small>Focale</small>
            {optics.effective_focal_length_mm.toFixed(0)} mm
          </span>
          <span>
            <small>F/D</small>f/{optics.f_ratio.toFixed(1)}
          </span>
          <span>
            <small>Champ</small>
            {optics.fov_width_deg.toFixed(2)}° × {optics.fov_height_deg.toFixed(2)}°
          </span>
          <span>
            <small>Échantillonnage</small>
            {optics.pixel_scale_arcsec.toFixed(2)}″/px
          </span>
        </div>
      )}

      <h2 className="m-section-title">Préréglages</h2>
      <div className="m-row m-wrap">
        {PRESET_BUTTONS.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            className="m-btn"
            aria-pressed={picking === kind}
            disabled={presets === null}
            onClick={() => setPicking((k) => (k === kind ? null : kind))}
          >
            {label}
          </button>
        ))}
      </div>
      {presetItems.length > 0 && (
        <ul className="m-list">
          {presetItems.map((p) => (
            <li key={p.id}>
              <button type="button" className="m-list-item" onClick={() => pickPreset(p.apply, p.name)}>
                <strong>{p.name}</strong>
              </button>
            </li>
          ))}
        </ul>
      )}

      <label className="m-field">
        Nom
        <input className="m-input" value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </label>

      <h2 className="m-section-title">Instrument</h2>
      <div className="m-chips" role="group" aria-label="Catégorie d'instrument">
        {CATEGORIES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={form.category === value}
            onClick={() => set({ category: value })}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="m-grid-3">
        {num("Focale (mm)", "focal_length_mm", { min: 10 })}
        {num("Diamètre (mm)", "aperture_mm", { min: 10 })}
        {num("Réducteur", "reducer_factor", { step: "0.01", min: 0.2, max: 5 })}
      </div>

      <h2 className="m-section-title">Caméra</h2>
      <label className="m-field">
        Nom de la caméra
        <input
          className="m-input"
          value={form.camera_name}
          onChange={(e) => set({ camera_name: e.target.value })}
        />
      </label>
      <div className="m-segmented m-segmented-2" role="group" aria-label="Type de capteur">
        <button type="button" aria-pressed={form.sensor_type === "OSC"} onClick={() => set({ sensor_type: "OSC" })}>
          Couleur
        </button>
        <button type="button" aria-pressed={form.sensor_type === "MONO"} onClick={() => set({ sensor_type: "MONO" })}>
          Monochrome
        </button>
      </div>
      <div className="m-grid-3">
        {num("Largeur (mm)", "sensor_width_mm", { step: "0.01", min: 1 })}
        {num("Hauteur (mm)", "sensor_height_mm", { step: "0.01", min: 1 })}
        {num("Pixel (µm)", "pixel_size_um", { step: "0.01", min: 0.5 })}
      </div>

      <h2 className="m-section-title">Filtres possédés</h2>
      <div className="m-chips" role="group" aria-label="Filtres possédés">
        {(presets?.filters ?? []).map((f) => (
          <button
            key={f.code}
            type="button"
            aria-pressed={form.owned_filters.includes(f.code)}
            onClick={() => toggleFilter(f.code)}
          >
            {f.label_fr}
          </button>
        ))}
      </div>

      <h2 className="m-section-title">Mosaïque</h2>
      <div className="m-grid-3">
        {num("Recouvrement (%)", "mosaic_overlap_pct", { step: "1", min: 5, max: 40 })}
        {num("Panneaux max", "max_mosaic_panels", { step: "1", min: 1, max: 9 })}
      </div>
      <label className="m-check">
        <input
          type="checkbox"
          checked={form.allow_camera_rotation}
          onChange={(e) => set({ allow_camera_rotation: e.target.checked })}
        />
        Rotation du capteur possible
      </label>
      <label className="m-check">
        <input
          type="checkbox"
          checked={form.is_default}
          onChange={(e) => set({ is_default: e.target.checked })}
        />
        Matériel par défaut
      </label>

      {note && (
        <p className={note.kind === "error" ? "m-note m-note-error" : "m-note"} role="status">
          {note.text}
        </p>
      )}
      <button
        type="button"
        className="m-btn m-btn-primary"
        disabled={busy || !form.name.trim()}
        onClick={() => void save()}
      >
        {busy ? "Enregistrement…" : "Enregistrer"}
      </button>
      {!isNew && props.rigs.length > 1 && (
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
              Supprimer ce matériel…
            </button>
          )}
        </div>
      )}
    </section>
  );
}
