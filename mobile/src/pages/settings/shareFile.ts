import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

// Le téléchargement par lien ne fonctionne pas dans la WebView : le fichier est écrit dans le
// cache de l'application puis confié à la feuille de partage Android.
export async function shareFile(opts: {
  path: string;
  title: string;
  /** Texte UTF-8, ou contenu binaire. */
  data: string | Blob;
}): Promise<void> {
  const { uri } =
    typeof opts.data === "string"
      ? await Filesystem.writeFile({
          path: opts.path,
          data: opts.data,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        })
      : await Filesystem.writeFile({
          path: opts.path,
          data: await toBase64(opts.data), // sans `encoding`, Filesystem attend du base64
          directory: Directory.Cache,
        });
  try {
    await Share.share({ title: opts.title, files: [uri] });
  } catch (err) {
    // Partage annulé : rien à signaler.
    if (!/cancel/i.test(err instanceof Error ? err.message : "")) throw err;
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("Lecture impossible."));
    reader.readAsDataURL(blob);
  });
}
