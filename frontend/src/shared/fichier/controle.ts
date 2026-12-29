/**
 * Le contrôle d'un fichier joint avant l'envoi (repris de compta `lib/fileSecurity.ts`).
 *
 * Mêmes règles que le serveur — `backend/ugp/fichiers.py` : 10 Mo au plus, un type lu dans les
 * premiers octets, jamais dans le nom. Le serveur reste juge (il décompresse l'archive pour
 * distinguer XLSX et DOCX, et passe ClamAV) : ceci évite seulement d'attendre pour un refus
 * déjà connu, et dit tout de suite pourquoi.
 */

export const TAILLE_MAX = 10 * 1024 * 1024;

/** Ce que l'écran sait refuser avant l'envoi ; traduit par `depot.*`. */
export type Refus = "vide" | "trop_gros" | "type" | "contenu";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Les types acceptés et leurs premiers octets : PDF, JPEG, PNG, et l'archive ZIP de XLSX et DOCX. */
const SIGNATURES: Record<string, number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d],
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  [XLSX]: [0x50, 0x4b, 0x03, 0x04],
  [DOCX]: [0x50, 0x4b, 0x03, 0x04],
};

export const TYPES_ACCEPTES = Object.keys(SIGNATURES);

/** Le type annoncé ; à défaut (navigateur qui n'en donne pas), celui de l'extension. */
function typeDe(fichier: File): string {
  if (fichier.type) return fichier.type;
  const extension = fichier.name.toLowerCase().split(".").pop() ?? "";
  const parExtension: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", xlsx: XLSX, docx: DOCX };
  return parExtension[extension] ?? "";
}

const commence = (entete: Uint8Array, signature: number[]) => signature.every((octet, i) => entete[i] === octet);

/** `null` si le fichier passe le contrôle ; sinon le refus à dire. */
export async function controler(fichier: File): Promise<Refus | null> {
  if (fichier.size === 0) return "vide";
  if (fichier.size > TAILLE_MAX) return "trop_gros";
  const signature = SIGNATURES[typeDe(fichier)];
  if (!signature) return "type";
  const entete = new Uint8Array(await fichier.slice(0, signature.length).arrayBuffer());
  return commence(entete, signature) ? null : "contenu";
}
