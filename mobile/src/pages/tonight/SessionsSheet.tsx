import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import type { NightPlan, RigWithOptics, SavedSession, Site, TwilightMode } from "@shared/types/astro";
import { defaultSessionName, missingSessionContext } from "@shared/utils/sessions";
import { Sheet } from "../../shell/Sheet";

const MISSING_LABEL = { site: "site supprimé", rig: "matériel supprimé" } as const;

/** Feuille « Sessions » : garder le programme affiché, retrouver ou supprimer une session. */
export function SessionsSheet(props: {
  plan: NightPlan | null;
  siteId: string;
  rigId: string;
  nightDate: string;
  twilightMode: TwilightMode;
  sites: Site[];
  rigs: RigWithOptics[];
  onReopen: (session: SavedSession) => void;
  onClose: () => void;
}) {
  const { plan, nightDate } = props;
  const [sessions, setSessions] = useState<SavedSession[] | null>(null);
  const [name, setName] = useState(plan ? defaultSessionName(nightDate, plan) : "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = async () => {
    try {
      setSessions(await api.listSessions());
    } catch (err) {
      setError(`Sessions non chargées : ${String(err)}`);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      await api.saveSession({
        name: name.trim() || defaultSessionName(nightDate, plan),
        night_date: nightDate,
        site_id: props.siteId,
        rig_id: props.rigId,
        target_count: plan.slots.length,
        twilight_mode: props.twilightMode,
        plan,
        notes: "",
      });
      setMessage("Programme sauvegardé sur le téléphone.");
      await load();
    } catch (err) {
      setError(`Sauvegarde impossible : ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setConfirmId(null);
    setError(null);
    try {
      await api.deleteSession(id);
      await load();
    } catch (err) {
      setError(`Suppression impossible : ${String(err)}`);
    }
  };

  return (
    <Sheet title="Sessions" onClose={props.onClose}>
      {plan ? (
        <>
          <label className="m-field">
            Nom
            <input className="m-input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            type="button"
            className="m-btn m-btn-primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? "Sauvegarde…" : "Sauvegarder ce plan"}
          </button>
        </>
      ) : (
        <p className="m-muted">Aucun programme affiché à sauvegarder.</p>
      )}
      {message && (
        <p className="m-note" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="m-note m-note-error" role="alert">
          {error}
        </p>
      )}

      <h3 className="m-section-title">Sessions sauvegardées</h3>
      {sessions === null ? (
        <p className="m-muted">Chargement…</p>
      ) : sessions.length === 0 ? (
        <p className="m-muted">Aucune session sauvegardée.</p>
      ) : (
        <ul className="m-sessions">
          {sessions.map((s) => {
            const missing = missingSessionContext(s, props.sites, props.rigs);
            return (
              <li key={s.id} className="m-session">
                <strong>{s.name}</strong>
                <span className="m-muted">
                  {s.night_date} · {s.plan.slots.map((sl) => sl.target.id).join(", ")} · couverture{" "}
                  {s.plan.coverage_pct.toFixed(0)}&nbsp;%
                  {missing ? ` · ${MISSING_LABEL[missing]}` : ""}
                </span>
                <div className="m-row">
                  {confirmId === s.id ? (
                    <>
                      <button
                        type="button"
                        className="m-btn m-btn-danger m-grow"
                        onClick={() => void remove(s.id)}
                      >
                        Confirmer la suppression
                      </button>
                      <button type="button" className="m-btn" onClick={() => setConfirmId(null)}>
                        Annuler
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="m-btn m-btn-primary m-grow"
                        disabled={missing !== null}
                        onClick={() => props.onReopen(s)}
                      >
                        Rouvrir
                      </button>
                      <button type="button" className="m-btn" onClick={() => setConfirmId(s.id)}>
                        Supprimer…
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
