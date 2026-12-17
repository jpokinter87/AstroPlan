import { useState } from "react";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { api } from "@shared/api/client";
import type { ImportReport } from "@shared/types/astro";
import { describeImportReport } from "@shared/utils/configExchange";
import { SubHeader } from "./SubHeader";

type Note = { kind: "ok" | "error"; text: string } | null;

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

/** Échange de configuration avec le PC : même fichier JSON que « Exporter… » / « Importer… ». */
export function ConfigScreen(props: { reload: (useDefaults: boolean) => Promise<void>; onBack: () => void }) {
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ text: string; report: ImportReport } | null>(null);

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

  // Le téléchargement par lien ne fonctionne pas dans la WebView : le fichier est écrit dans le
  // cache de l'application puis confié à la feuille de partage Android.
  const exportConfig = () =>
    run(async () => {
      const bundle = await api.getConfigBundle();
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const { uri } = await Filesystem.writeFile({
        path: `astroplan-config-${stamp}.json`,
        data: JSON.stringify(bundle, null, 2),
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      try {
        await Share.share({ title: "Configuration AstroPlan", files: [uri] });
      } catch (err) {
        if (!/cancel/i.test(errorText(err, ""))) throw err; // partage annulé : rien à signaler
      }
    }, "Export impossible.");

  const chooseFile = (file: File) =>
    run(async () => {
      const text = await file.text();
      setPending({ text, report: await api.importConfig(text, true) });
    }, "Fichier illisible.");

  const confirmImport = () =>
    run(async () => {
      if (!pending) return;
      await api.importConfig(pending.text, false);
      setPending(null);
      await props.reload(true);
      setNote({ kind: "ok", text: "Configuration importée." });
    }, "Import impossible.");

  const lines = pending ? describeImportReport(pending.report) : [];

  return (
    <section className="m-page m-form">
      <SubHeader title="Configuration" onBack={props.onBack} />
      <p className="m-muted">
        Sites, horizons et matériel, vers ou depuis un autre AstroPlan (PC, autre téléphone).
      </p>

      <h2 className="m-section-title">Exporter</h2>
      <button type="button" className="m-btn" disabled={busy} onClick={() => void exportConfig()}>
        Partager ma configuration…
      </button>

      <h2 className="m-section-title">Importer</h2>
      <label className={busy ? "m-btn m-file m-disabled" : "m-btn m-file"}>
        Choisir un fichier .json…
        <input
          type="file"
          accept=".json,application/json"
          hidden
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void chooseFile(file);
          }}
        />
      </label>
      <p className="m-muted">Rien n'est supprimé : les sites et le matériel sont ajoutés ou mis à jour.</p>

      {pending && (
        <div className="m-note m-preview">
          {lines.length === 0 ? (
            <p>Rien à importer : tout est déjà identique.</p>
          ) : (
            <>
              <p>Ce fichier va ajouter ou modifier :</p>
              <ul>
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
          <div className="m-row">
            {lines.length > 0 && (
              <button
                type="button"
                className="m-btn m-btn-primary"
                disabled={busy}
                onClick={() => void confirmImport()}
              >
                Importer
              </button>
            )}
            <button type="button" className="m-btn" onClick={() => setPending(null)}>
              {lines.length > 0 ? "Annuler" : "Fermer"}
            </button>
          </div>
        </div>
      )}

      {note && (
        <p className={note.kind === "error" ? "m-note m-note-error" : "m-note"} role="status">
          {note.text}
        </p>
      )}
    </section>
  );
}
