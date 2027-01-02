import type { FitsHeaderInput } from "../types/astro";

const FITS_BLOCK_BYTES = 2880;
const FITS_CARD_BYTES = 80;
/** 20 blocs FITS = 57 600 octets (720 cartes max) : suffit largement pour tout en-tête astro. */
export const MAX_HEADER_BYTES = 20 * FITS_BLOCK_BYTES;

const FITS_EXT_RE = /\.(?:fits?|fts)$/i;

export function isFitsFilename(name: string): boolean {
  return FITS_EXT_RE.test(name.trim());
}

/**
 * Extrait uniquement le texte ASCII des cartes d'en-tête FITS (80 octets par carte)
 * jusqu'à la carte `END`. Retourne `null` si les octets ne commencent pas par `SIMPLE`.
 */
export function extractFitsHeaderText(bytes: Uint8Array): string | null {
  if (bytes.length < FITS_CARD_BYTES) return null;
  const decoder = new TextDecoder("ascii");
  const firstCard = decoder.decode(bytes.subarray(0, FITS_CARD_BYTES));
  if (!firstCard.startsWith("SIMPLE")) return null;

  const limit = Math.min(bytes.length, MAX_HEADER_BYTES);
  const fullCards = Math.floor(limit / FITS_CARD_BYTES);
  let endBytes = fullCards * FITS_CARD_BYTES;

  for (let i = 0; i < fullCards; i++) {
    const offset = i * FITS_CARD_BYTES;
    if (
      bytes[offset] === 69 && // 'E'
      bytes[offset + 1] === 78 && // 'N'
      bytes[offset + 2] === 68 && // 'D'
      bytes[offset + 3] === 32 && // ' '
      bytes[offset + 4] === 32 &&
      bytes[offset + 5] === 32 &&
      bytes[offset + 6] === 32 &&
      bytes[offset + 7] === 32
    ) {
      endBytes = offset + FITS_CARD_BYTES;
      break;
    }
  }

  return decoder.decode(bytes.subarray(0, endBytes));
}

export interface ReadFitsResult {
  headers: FitsHeaderInput[];
  skippedNonFits: number;
}

/**
 * Lit les seuls en-têtes FITS (via `File.slice`) d'un lot de fichiers sélectionnés ou déposés.
 * Ignore les fichiers dont l'extension n'est pas `.fit` / `.fits` / `.fts`.
 */
export async function readFitsHeadersFromFiles(files: FileList | File[]): Promise<ReadFitsResult> {
  const list = Array.from(files);
  const headers: FitsHeaderInput[] = [];
  let skippedNonFits = 0;

  for (const file of list) {
    if (!isFitsFilename(file.name)) {
      skippedNonFits += 1;
      continue;
    }
    const slice = file.slice(0, MAX_HEADER_BYTES);
    const buf = new Uint8Array(await slice.arrayBuffer());
    const headerText = extractFitsHeaderText(buf);
    headers.push({
      filename: file.webkitRelativePath || file.name,
      header_text: headerText ?? "",
    });
  }

  return { headers, skippedNonFits };
}
