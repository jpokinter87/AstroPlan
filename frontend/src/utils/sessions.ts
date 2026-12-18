import type { NightPlan, SavedSession } from "../types/astro";

/** Nom proposé pour une session : « 2026-12-18 — M42 + M31 ». */
export function defaultSessionName(nightDate: string, plan: NightPlan): string {
  return `${nightDate} — ${plan.slots.map((s) => s.target.id).join(" + ")}`;
}

/** Site ou matériel de la session qui n'existe plus (la session ne peut plus être rouverte). */
export function missingSessionContext(
  session: Pick<SavedSession, "site_id" | "rig_id">,
  sites: ReadonlyArray<{ id: string }>,
  rigs: ReadonlyArray<{ rig: { id: string } }>,
): "site" | "rig" | null {
  if (!sites.some((s) => s.id === session.site_id)) return "site";
  if (!rigs.some((r) => r.rig.id === session.rig_id)) return "rig";
  return null;
}

/**
 * Requête `/api/planner/evaluate` rejouant les créneaux sauvegardés : elle fournit les courbes
 * d'altitude du plan figé (le plan lui-même reste celui de la session).
 */
export function sessionEvaluateRequest(session: SavedSession, transitionMinutes: number) {
  return {
    site_id: session.site_id,
    rig_id: session.rig_id,
    night_date: session.night_date,
    twilight_mode: session.twilight_mode,
    transition_minutes: transitionMinutes,
    slots: session.plan.slots.map((sl) => ({
      target_id: sl.target.id,
      start_utc: sl.start_utc,
      end_utc: sl.end_utc,
      camera_pa_deg: sl.framing.camera_pa_deg,
    })),
  };
}

/** Cibles de la session, à épingler pour « Recalculer avec ces cibles ». */
export function sessionTargetIds(session: SavedSession): string[] {
  return [...new Set(session.plan.slots.map((sl) => sl.target.id))];
}
