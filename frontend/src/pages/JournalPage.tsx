import { useEffect, useState } from "react";
import { api } from "../api/client";
import { NumberInput } from "../components/NumberInput";
import type {
  FilterCode,
  ObservationProject,
  PresetsResponse,
  ProjectStatus,
  RigWithOptics,
  Site,
  TargetRequirements,
} from "../types/astro";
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
}

export function JournalPage({ sites, rigs, presets }: JournalPageProps) {
  const [projects, setProjects] = useState<ObservationProject[]>([]);
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "all">("all");
  const [newTargetId, setNewTargetId] = useState("");
  const [newGoalHours, setNewGoalHours] = useState(4);
  const [goalTouched, setGoalTouched] = useState(false);
  const [newRequirements, setNewRequirements] = useState<TargetRequirements | null>(null);
  const [newStatus, setNewStatus] = useState<ProjectStatus>("todo");

  // Log form
  const [logTarget, setLogTarget] = useState<string | null>(null);
  const [logDate, setLogDate] = useState(todayIsoDate());
  const [logSiteId, setLogSiteId] = useState(sites[0]?.id ?? "");
  const [logRigId, setLogRigId] = useState(rigs[0]?.rig.id ?? "");
  const [logFilter, setLogFilter] = useState<FilterCode>("UV_IR_CUT");
  const [logCount, setLogCount] = useState(30);
  const [logSubSec, setLogSubSec] = useState(180);
  const [logNotes, setLogNotes] = useState("");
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

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTargetId.trim()) return;
    setError(null);
    try {
      await api.createProject({
        target_id: newTargetId.trim(),
        status: newStatus,
        goal_hours: newGoalHours,
        notes: "",
      });
      setNewTargetId("");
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
      setLogTarget(null);
      setLogNotes("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur d'enregistrement.");
    }
  };

  const visible =
    statusFilter === "all" ? projects : projects.filter((p) => p.status === statusFilter);

  return (
    <div className="col" style={{ gap: "1rem" }}>
      {error && <div className="alert alert-error">{error}</div>}

      <form className="card row" style={{ alignItems: "flex-end" }} onSubmit={(e) => void handleAddProject(e)}>
        <label className="field" style={{ flex: "1 1 200px" }}>
          Ajouter une cible au suivi
          <input
            required
            placeholder="Ex: M31, NGC7000, IC434..."
            value={newTargetId}
            onChange={(e) => setNewTargetId(e.target.value)}
          />
        </label>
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
          Aucun projet d'observation pour ce filtre. Ajoute une cible ci-dessus ou depuis le
          catalogue !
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
                    onClick={() => setLogTarget(proj.target_id)}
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

      {logTarget && (
        <div className="modal-backdrop" onClick={() => setLogTarget(null)}>
          <form
            className="modal-box col"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleAddLog(e)}
          >
            <div className="card-header">
              <h3 className="card-title">Enregistrer une séance — {logTarget}</h3>
              <button type="button" className="btn btn-sm" onClick={() => setLogTarget(null)}>
                Fermer
              </button>
            </div>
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
    </div>
  );
}
