import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { NumberInput } from "../components/NumberInput";
import type {
  FilterCode,
  FitsSessionCandidate,
  JournalLogDraft,
  ObservationProject,
  ParseFitsResponse,
  PresetsResponse,
  ProjectStatus,
  RigWithOptics,
  Site,
  Target,
  TargetRequirements,
} from "../types/astro";
import { readFitsHeadersFromFiles } from "../utils/fitsHeader";
import {
  formatDuration,
  formatHoursRange,
  PROJECT_STATUS_LABELS,
  todayIsoDate,
} from "../utils/format";

interface JournalPageProps {
  sites: Site[];
  rigs: RigWithOptics[];
  presets: PresetsResponse | null;
  activeSiteId?: string;
  activeRigId?: string;
  pendingDrafts?: JournalLogDraft[] | null;
  onClearPendingDrafts?: () => void;
}

interface EditableFitsRow extends FitsSessionCandidate {
  key: string;
  selected: boolean;
  site_id: string;
  rig_id: string;
}

function defaultSubExposureSec(rigs: RigWithOptics[], rigId: string): number {
  const entry = rigs.find((r) => r.rig.id === rigId);
  return entry?.rig.category === "smart_telescope" ? 10 : 180;
}

export function JournalPage({
  sites,
  rigs,
  presets,
  activeSiteId,
  activeRigId,
  pendingDrafts = null,
  onClearPendingDrafts,
}: JournalPageProps) {
  const [projects, setProjects] = useState<ObservationProject[]>([]);
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "all">("all");
  const [newTargetId, setNewTargetId] = useState("");
  const [targetMatches, setTargetMatches] = useState<Target[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newGoalHours, setNewGoalHours] = useState(4);
  const [goalTouched, setGoalTouched] = useState(false);
  const [newRequirements, setNewRequirements] = useState<TargetRequirements | null>(null);
  const [newStatus, setNewStatus] = useState<ProjectStatus>("todo");

  const defaultSiteId = activeSiteId || sites[0]?.id || "";
  const defaultRigId = activeRigId || rigs[0]?.rig.id || "";

  // Log form (manuel ou pré-rempli depuis Planifier)
  const [logTarget, setLogTarget] = useState<string | null>(null);
  const [logDate, setLogDate] = useState(todayIsoDate());
  const [logSiteId, setLogSiteId] = useState(defaultSiteId);
  const [logRigId, setLogRigId] = useState(defaultRigId);
  const [logFilter, setLogFilter] = useState<FilterCode>("UV_IR_CUT");
  const [logCount, setLogCount] = useState(30);
  const [logSubSec, setLogSubSec] = useState(180);
  const [logNotes, setLogNotes] = useState("");
  const [draftQueue, setDraftQueue] = useState<JournalLogDraft[]>([]);
  const [draftIdx, setDraftIdx] = useState(0);
  const [savedDraftIndices, setSavedDraftIndices] = useState<number[]>([]);

  // Import FITS modal
  const [fitsModalOpen, setFitsModalOpen] = useState(false);
  const [fitsBusy, setFitsBusy] = useState(false);
  const [fitsSaving, setFitsSaving] = useState(false);
  const [fitsDragOver, setFitsDragOver] = useState(false);
  const [fitsResult, setFitsResult] = useState<ParseFitsResponse | null>(null);
  const [fitsSkippedNonFits, setFitsSkippedNonFits] = useState(0);
  const [fitsRows, setFitsRows] = useState<EditableFitsRow[]>([]);
  const [fitsError, setFitsError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const list = await api.listProjects();
    setProjects(list);
  };

  useEffect(() => {
    load().catch((err: unknown) =>
      setError(err instanceof Error ? err.message : "Impossible de charger le journal."),
    );
  }, []);

  // Autocomplétion catalogue pour l'ajout d'une cible au suivi
  useEffect(() => {
    const q = newTargetId.trim();
    if (!q || !searchOpen) {
      setTargetMatches([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .searchCatalog(q, 8)
        .then((res) => {
          if (!cancelled) setTargetMatches(res);
        })
        .catch(() => {
          if (!cancelled) setTargetMatches([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [newTargetId, searchOpen]);

  // Objectif pré-rempli par la borne haute du temps d'intégration estimé de la cible saisie.
  useEffect(() => {
    const id = newTargetId.trim();
    setNewRequirements(null);
    if (!id) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .getTargetRequirements(id)
        .then((req) => {
          if (cancelled) return;
          setNewRequirements(req);
          if (!goalTouched) setNewGoalHours(req.integration_hours[1]);
        })
        .catch(() => undefined);
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [newTargetId, goalTouched]);

  const applyDraftToForm = (draft: JournalLogDraft) => {
    const rigId = draft.rig_id || defaultRigId;
    const subSec = defaultSubExposureSec(rigs, rigId);
    const estCount =
      draft.duration_minutes && draft.duration_minutes > 0
        ? Math.max(1, Math.round((draft.duration_minutes * 60) / subSec))
        : 30;
    setLogTarget(draft.target_id);
    setLogDate(draft.session_date || todayIsoDate());
    setLogSiteId(draft.site_id || defaultSiteId);
    setLogRigId(rigId);
    setLogFilter(draft.filter_used || "UV_IR_CUT");
    setLogSubSec(subSec);
    setLogCount(estCount);
    setLogNotes("");
  };

  // Réception d'un ou plusieurs brouillons depuis Planifier (carte cible ou session sauvegardée)
  useEffect(() => {
    if (!pendingDrafts || pendingDrafts.length === 0) return;
    setDraftQueue(pendingDrafts);
    setDraftIdx(0);
    setSavedDraftIndices([]);
    applyDraftToForm(pendingDrafts[0]);
    onClearPendingDrafts?.();
  }, [pendingDrafts]);

  const openManualLog = (targetId: string) => {
    setDraftQueue([]);
    setDraftIdx(0);
    setSavedDraftIndices([]);
    setLogTarget(targetId);
    setLogDate(todayIsoDate());
    setLogSiteId(defaultSiteId);
    setLogRigId(defaultRigId);
    const subSec = defaultSubExposureSec(rigs, defaultRigId);
    setLogSubSec(subSec);
    setLogCount(30);
    setLogNotes("");
  };

  const closeLogModal = () => {
    setLogTarget(null);
    setDraftQueue([]);
    setSavedDraftIndices([]);
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTargetId.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await api.createProject({
        target_id: newTargetId.trim(),
        status: newStatus,
        goal_hours: newGoalHours,
        notes: "",
      });
      setNewTargetId("");
      setTargetMatches([]);
      setSearchOpen(false);
      setGoalTouched(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur d'ajout.");
    }
  };

  const handleStatusChange = async (proj: ObservationProject, status: ProjectStatus) => {
    setError(null);
    try {
      await api.upsertProject(proj.target_id, {
        status,
        goal_hours: proj.goal_hours,
        notes: proj.notes,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de mettre à jour le statut.");
    }
  };

  const handleDeleteProject = async (targetId: string) => {
    if (!window.confirm(`Retirer le projet ${targetId} et toutes ses poses du journal ?`)) return;
    setError(null);
    try {
      await api.deleteProject(targetId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de supprimer le projet.");
    }
  };

  const handleDeleteLog = async (logId: string) => {
    if (!window.confirm("Supprimer cette entrée de poses du journal ?")) return;
    setError(null);
    try {
      await api.deleteLog(logId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de supprimer l'entrée.");
    }
  };

  const handleAddLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logTarget) return;
    setError(null);
    setNotice(null);
    try {
      await api.addLog({
        target_id: logTarget,
        session_date: logDate,
        site_id: logSiteId || null,
        rig_id: logRigId || null,
        filter_used: logFilter,
        exposure_count: logCount,
        sub_exposure_sec: logSubSec,
        notes: logNotes,
      });
      await load();

      if (draftQueue.length > 1) {
        const nextSaved = savedDraftIndices.includes(draftIdx)
          ? savedDraftIndices
          : [...savedDraftIndices, draftIdx];
        setSavedDraftIndices(nextSaved);
        const nextIdx = draftQueue.findIndex((_, i) => !nextSaved.includes(i));
        if (nextIdx >= 0) {
          setDraftIdx(nextIdx);
          applyDraftToForm(draftQueue[nextIdx]);
          setNotice(`${logTarget} consigné — passe à ${draftQueue[nextIdx].target_id}.`);
          return;
        }
        setNotice(`${nextSaved.length} cible(s) de la session consignées dans le journal.`);
      } else {
        setNotice(`Séance enregistrée pour ${logTarget}.`);
      }
      closeLogModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur d'enregistrement.");
    }
  };

  const processFitsFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setFitsBusy(true);
    setFitsError(null);
    setFitsResult(null);
    setFitsRows([]);
    try {
      const { headers, skippedNonFits } = await readFitsHeadersFromFiles(files);
      setFitsSkippedNonFits(skippedNonFits);
      if (headers.length === 0) {
        setFitsError("Aucun fichier .fit / .fits / .fts trouvé dans cette sélection.");
        return;
      }
      const parsed = await api.parseFitsHeaders(headers);
      setFitsResult(parsed);
      setFitsRows(
        parsed.sessions.map((s, idx) => ({
          ...s,
          key: `${s.target_id}-${s.session_date}-${s.filter_used}-${idx}`,
          selected: true,
          site_id: defaultSiteId,
          rig_id: s.rig_id ?? defaultRigId,
        })),
      );
    } catch (err) {
      setFitsError(err instanceof Error ? err.message : "Impossible d'analyser les fichiers FITS.");
    } finally {
      setFitsBusy(false);
    }
  };

  const updateFitsRow = <K extends keyof EditableFitsRow>(
    key: string,
    field: K,
    value: EditableFitsRow[K],
  ) => {
    setFitsRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, [field]: value };
        if (field === "exposure_count" || field === "sub_exposure_sec") {
          next.total_minutes = Math.round(((next.exposure_count * next.sub_exposure_sec) / 60) * 10) / 10;
        }
        return next;
      }),
    );
  };

  const handleConfirmFitsImport = async () => {
    const selected = fitsRows.filter((r) => r.selected && r.target_id.trim());
    if (selected.length === 0) return;
    setFitsSaving(true);
    setFitsError(null);
    try {
      for (const row of selected) {
        const noteParts = [
          row.is_stacked
            ? `Import FITS empilé (${row.file_count} fichier)`
            : `Import FITS (${row.file_count} brute${row.file_count > 1 ? "s" : ""})`,
          row.instrument_hint,
        ].filter(Boolean);
        await api.addLog({
          target_id: row.target_id.trim(),
          session_date: row.session_date,
          site_id: row.site_id || null,
          rig_id: row.rig_id || null,
          filter_used: row.filter_used,
          exposure_count: row.exposure_count,
          sub_exposure_sec: row.sub_exposure_sec,
          notes: noteParts.join(" · "),
        });
      }
      await load();
      setFitsModalOpen(false);
      setFitsResult(null);
      setFitsRows([]);
      setNotice(
        `${selected.length} séance${selected.length > 1 ? "s" : ""} importée${selected.length > 1 ? "s" : ""} depuis les en-têtes FITS.`,
      );
    } catch (err) {
      setFitsError(err instanceof Error ? err.message : "Échec de l'enregistrement des séances.");
    } finally {
      setFitsSaving(false);
    }
  };

  const visible =
    statusFilter === "all" ? projects : projects.filter((p) => p.status === statusFilter);
  const selectedFitsCount = fitsRows.filter((r) => r.selected && r.target_id.trim()).length;

  return (
    <div className="col" style={{ gap: "1rem" }}>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && (
        <div className="badge badge-success" style={{ padding: "0.5rem 0.8rem" }}>
          {notice}
        </div>
      )}

      <form className="card row" style={{ alignItems: "flex-end" }} onSubmit={(e) => void handleAddProject(e)}>
        <div className="field" style={{ flex: "1 1 220px", position: "relative" }}>
          <label className="field" style={{ gap: "0.25rem" }}>
            Ajouter une cible au suivi
            <input
              required
              placeholder="Ex: M31, Andromède, NGC7000, Cheval..."
              value={newTargetId}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 160)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearchOpen(false);
              }}
              onChange={(e) => {
                setNewTargetId(e.target.value);
                setSearchOpen(true);
              }}
            />
          </label>
          {searchOpen && targetMatches.length > 0 && (
            <div
              style={{
                position: "absolute",
                top: "100%",
                left: 0,
                right: 0,
                zIndex: 40,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-strong)",
                borderRadius: 8,
                marginTop: 4,
                maxHeight: 230,
                overflowY: "auto",
              }}
            >
              {targetMatches.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="list-item"
                  style={{ borderRadius: 0, border: "none", borderBottom: "1px solid var(--border)" }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setNewTargetId(t.id);
                    setTargetMatches([]);
                    setSearchOpen(false);
                    setGoalTouched(false);
                  }}
                >
                  <span>
                    <strong>{t.id}</strong> {t.common_name_fr}
                  </span>
                  <span className="muted mono">{t.object_type}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="field" style={{ width: 155 }}>
          Objectif (heures)
          <NumberInput
            min={0.5}
            max={200}
            step={0.5}
            value={newGoalHours}
            onChange={(v) => {
              setNewGoalHours(v);
              setGoalTouched(true);
            }}
          />
          {newRequirements && (
            <span className="muted" style={{ fontSize: "0.74rem" }}>
              Conseillé : {formatHoursRange(newRequirements.integration_hours)}
            </span>
          )}
        </label>
        <label className="field" style={{ width: 160 }}>
          Statut initial
          <select
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value as ProjectStatus)}
          >
            <option value="todo">À faire</option>
            <option value="in_progress">En cours</option>
            <option value="completed">Terminé</option>
          </select>
        </label>
        <button type="submit" className="btn btn-primary" style={{ minHeight: 38 }}>
          + Ajouter au journal
        </button>
        <button
          type="button"
          className="btn"
          style={{ minHeight: 38 }}
          title="Lire les en-têtes de fichiers ou d'un dossier FITS (Seestar, ASIAIR, N.I.N.A., Siril)"
          onClick={() => {
            setFitsError(null);
            setFitsResult(null);
            setFitsRows([]);
            setFitsSkippedNonFits(0);
            setFitsModalOpen(true);
          }}
        >
          Importer FITS…
        </button>
      </form>

      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="segmented">
          {(["all", "in_progress", "todo", "completed"] as const).map((st) => (
            <button
              key={st}
              type="button"
              className={statusFilter === st ? "active" : ""}
              onClick={() => setStatusFilter(st)}
            >
              {st === "all" ? `Tous (${projects.length})` : PROJECT_STATUS_LABELS[st]}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card muted">
          Aucun projet d'observation pour ce filtre. Ajoute une cible ci-dessus, importe un dossier
          FITS ou consigne une séance depuis Planifier !
        </div>
      ) : (
        <div className="grid-2">
          {visible.map((proj) => (
            <div key={proj.target_id} className="card col">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div className="row">
                  <strong style={{ fontSize: "1.05rem" }}>{proj.target_id}</strong>
                  <select
                    value={proj.status}
                    onChange={(e) =>
                      void handleStatusChange(proj, e.target.value as ProjectStatus)
                    }
                  >
                    <option value="todo">À faire</option>
                    <option value="in_progress">En cours</option>
                    <option value="completed">Terminé</option>
                  </select>
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => openManualLog(proj.target_id)}
                  >
                    + Logger des poses
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => void handleDeleteProject(proj.target_id)}
                  >
                    Retirer
                  </button>
                </div>
              </div>

              <div className="row mono" style={{ justifyContent: "space-between", fontSize: "0.85rem" }}>
                <span>
                  Cumul : <strong>{formatDuration(proj.total_minutes)}</strong> / {proj.goal_hours} h
                </span>
                <span>{proj.progress_pct.toFixed(0)} %</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${proj.progress_pct}%` }} />
              </div>

              {Object.keys(proj.minutes_by_filter).length > 0 && (
                <div className="row">
                  {Object.entries(proj.minutes_by_filter).map(([flt, mins]) => (
                    <span key={flt} className="badge mono">
                      {flt} : {formatDuration(mins)}
                    </span>
                  ))}
                </div>
              )}

              {proj.logs.length > 0 && (
                <table className="data-table mono">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Filtre</th>
                      <th>Poses</th>
                      <th>Total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {proj.logs.map((l) => (
                      <tr key={l.id}>
                        <td>{l.session_date}</td>
                        <td>{l.filter_used}</td>
                        <td>
                          {l.exposure_count} × {l.sub_exposure_sec}s
                        </td>
                        <td>{formatDuration(l.total_minutes)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => void handleDeleteLog(l.id)}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Modale d'enregistrement de séance (manuelle ou pré-remplie depuis Planifier) */}
      {logTarget && (
        <div className="modal-backdrop" onClick={closeLogModal}>
          <form
            className="modal-box col"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleAddLog(e)}
          >
            <div className="card-header">
              <h3 className="card-title">
                Enregistrer une séance — {draftQueue[draftIdx]?.target_label ?? logTarget}
              </h3>
              <button type="button" className="btn btn-sm" onClick={closeLogModal}>
                Fermer
              </button>
            </div>

            {draftQueue.length > 1 && (
              <div className="row" style={{ gap: "0.35rem" }}>
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  Cibles de la session ({savedDraftIndices.length}/{draftQueue.length}) :
                </span>
                {draftQueue.map((d, i) => {
                  const done = savedDraftIndices.includes(i);
                  return (
                    <button
                      key={`${d.target_id}-${i}`}
                      type="button"
                      className={`btn btn-sm ${i === draftIdx ? "btn-primary" : ""}`}
                      onClick={() => {
                        setDraftIdx(i);
                        applyDraftToForm(d);
                      }}
                    >
                      {done ? "✓ " : ""}
                      {d.target_id}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid-2">
              <label className="field">
                Date
                <input
                  type="date"
                  required
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                />
              </label>
              <label className="field">
                Filtre utilisé
                <select
                  value={logFilter}
                  onChange={(e) => setLogFilter(e.target.value as FilterCode)}
                >
                  {(presets?.filters ?? []).map((f) => (
                    <option key={f.code} value={f.code}>
                      {f.label_fr}
                    </option>
                  ))}
                  <option value="NONE">Aucun</option>
                </select>
              </label>
              <label className="field">
                Nombre de poses retenues
                <NumberInput
                  min={1}
                  required
                  value={logCount}
                  onChange={(v) => setLogCount(v)}
                />
              </label>
              <label className="field">
                Durée unitaire (secondes)
                <NumberInput
                  min={1}
                  required
                  value={logSubSec}
                  onChange={(v) => setLogSubSec(v)}
                />
              </label>
              <label className="field">
                Site
                <select value={logSiteId} onChange={(e) => setLogSiteId(e.target.value)}>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Rig
                <select value={logRigId} onChange={(e) => setLogRigId(e.target.value)}>
                  {rigs.map(({ rig }) => (
                    <option key={rig.id} value={rig.id}>
                      {rig.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              Notes (guidage, transparence, buée...)
              <textarea
                rows={2}
                value={logNotes}
                onChange={(e) => setLogNotes(e.target.value)}
              />
            </label>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="mono muted">
                Total ajouté : <strong>{formatDuration((logCount * logSubSec) / 60)}</strong>
              </span>
              <button type="submit" className="btn btn-primary">
                Enregistrer la séance
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modale d'import FITS (en-têtes uniquement, brutes et masters empilés) */}
      {fitsModalOpen && (
        <div className="modal-backdrop" onClick={() => !fitsSaving && setFitsModalOpen(false)}>
          <div className="modal-box fits-modal-box col" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h3 className="card-title">Importer des séances depuis des fichiers FITS</h3>
              <button
                type="button"
                className="btn btn-sm"
                disabled={fitsSaving}
                onClick={() => setFitsModalOpen(false)}
              >
                Fermer
              </button>
            </div>

            <div
              className={`drop-zone col ${fitsDragOver ? "drag-over" : ""}`}
              style={{ alignItems: "center", gap: "0.6rem" }}
              onDragOver={(e) => {
                e.preventDefault();
                setFitsDragOver(true);
              }}
              onDragLeave={() => setFitsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setFitsDragOver(false);
                if (e.dataTransfer.files.length > 0) {
                  void processFitsFiles(e.dataTransfer.files);
                }
              }}
            >
              <div>
                Glissez vos fichiers <code>.fit</code> / <code>.fits</code> ici ou choisissez un lot
                / un dossier entier.
              </div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                Seuls les en-têtes FITS sont lus (rapide même sur 500 brutes, gère aussi les masters
                empilés Seestar / Siril et ignore darks / flats / bias).
              </div>
              <div className="row" style={{ justifyContent: "center" }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".fit,.fits,.fts,.FIT,.FITS,.FTS"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    if (e.target.files?.length) void processFitsFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  style={{ display: "none" }}
                  {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                  onChange={(e) => {
                    if (e.target.files?.length) void processFitsFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={fitsBusy || fitsSaving}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {fitsBusy ? "Analyse en cours…" : "Choisir des fichiers FITS"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={fitsBusy || fitsSaving}
                  onClick={() => folderInputRef.current?.click()}
                >
                  Choisir un dossier…
                </button>
              </div>
            </div>

            {fitsError && <div className="alert alert-error">{fitsError}</div>}

            {fitsResult && (
              <div className="row muted mono" style={{ fontSize: "0.8rem", gap: "0.6rem" }}>
                <span>{fitsResult.parsed_light_files} image(s) retenue(s)</span>
                {fitsResult.ignored_calibration > 0 && (
                  <span>· {fitsResult.ignored_calibration} calibration(s) ignorée(s)</span>
                )}
                {fitsResult.ignored_invalid > 0 && (
                  <span>· {fitsResult.ignored_invalid} FITS illisible(s)</span>
                )}
                {fitsSkippedNonFits > 0 && (
                  <span>· {fitsSkippedNonFits} non-FITS ignoré(s)</span>
                )}
              </div>
            )}

            {fitsResult?.warnings_fr.map((w, i) => (
              <div key={i} className="alert">
                {w}
              </div>
            ))}

            {fitsRows.length > 0 && (
              <div style={{ overflowX: "auto", maxHeight: "48vh", overflowY: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th />
                      <th>Cible</th>
                      <th>Nuit</th>
                      <th>Filtre</th>
                      <th>Poses</th>
                      <th>Pose (s)</th>
                      <th>Total</th>
                      <th>Site</th>
                      <th>Rig</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fitsRows.map((row) => (
                      <tr key={row.key}>
                        <td>
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) => updateFitsRow(row.key, "selected", e.target.checked)}
                          />
                        </td>
                        <td>
                          <input
                            value={row.target_id}
                            style={{ width: 110 }}
                            onChange={(e) => updateFitsRow(row.key, "target_id", e.target.value)}
                          />
                          {row.common_name_fr && (
                            <div className="muted" style={{ fontSize: "0.72rem" }}>
                              {row.common_name_fr}
                            </div>
                          )}
                          {row.is_stacked && (
                            <span className="badge" style={{ marginTop: 2 }}>
                              Empilé
                            </span>
                          )}
                        </td>
                        <td>
                          <input
                            type="date"
                            value={row.session_date}
                            onChange={(e) => updateFitsRow(row.key, "session_date", e.target.value)}
                          />
                        </td>
                        <td>
                          <select
                            value={row.filter_used}
                            onChange={(e) =>
                              updateFitsRow(row.key, "filter_used", e.target.value as FilterCode)
                            }
                          >
                            {(presets?.filters ?? []).map((f) => (
                              <option key={f.code} value={f.code}>
                                {f.label_fr}
                              </option>
                            ))}
                            <option value="NONE">Aucun</option>
                          </select>
                        </td>
                        <td style={{ width: 78 }}>
                          <NumberInput
                            min={1}
                            value={row.exposure_count}
                            onChange={(v) => updateFitsRow(row.key, "exposure_count", v)}
                          />
                        </td>
                        <td style={{ width: 78 }}>
                          <NumberInput
                            min={1}
                            value={row.sub_exposure_sec}
                            onChange={(v) => updateFitsRow(row.key, "sub_exposure_sec", v)}
                          />
                        </td>
                        <td className="mono">{formatDuration(row.total_minutes)}</td>
                        <td>
                          <select
                            value={row.site_id}
                            onChange={(e) => updateFitsRow(row.key, "site_id", e.target.value)}
                          >
                            {sites.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td title={row.instrument_hint || undefined}>
                          <select
                            value={row.rig_id}
                            onChange={(e) => updateFitsRow(row.key, "rig_id", e.target.value)}
                          >
                            {rigs.map(({ rig }) => (
                              <option key={rig.id} value={rig.id}>
                                {rig.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {fitsResult && fitsRows.length === 0 && (
              <div className="muted">
                Aucune image utile (LIGHT avec temps de pose) détectée dans ces fichiers.
              </div>
            )}

            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedFitsCount === 0 || fitsSaving}
                onClick={() => void handleConfirmFitsImport()}
              >
                {fitsSaving
                  ? "Enregistrement…"
                  : `Enregistrer ${selectedFitsCount} séance${selectedFitsCount > 1 ? "s" : ""}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
