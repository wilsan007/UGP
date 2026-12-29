/** L'état d'une liste, écrit dans l'adresse : une page se partage et se retrouve à l'identique. */

/** Fixé par le serveur (backend/ugp/liste.py, TAILLE_PAGE). */
export const PAR_PAGE = 50;

export interface RechercheListe {
  page?: number | undefined;
  /** Le texte cherché. */
  q?: string | undefined;
  /** Un tri de la liste fermée du serveur ; absent : l'ordre naturel de la liste. */
  tri?: string | undefined;
}

/** Ce que le serveur répond à toute demande de liste. */
export interface PageListe<T> {
  lignes: T[];
  total: number;
}

const TRI = /^[a-z][a-z0-9_]*$/;
/** Le serveur ne lit pas au-delà. */
export const Q_MAX = 100;

/**
 * Ne garde de l'adresse que ce qui a un sens. Chaque champ est toujours présent : le routeur fusionne
 * la recherche brute avec ce résultat, une valeur invalide doit donc être écrasée.
 */
export function validerRecherche({ page, q, tri }: Record<string, unknown>): RechercheListe {
  // Le routeur lit `?q=2026` comme un nombre : c'est pourtant bien un texte cherché.
  const texte = typeof q === "number" ? String(q) : typeof q === "string" ? q.trim().slice(0, Q_MAX) : "";
  return {
    page: typeof page === "number" && Number.isSafeInteger(page) && page > 1 ? page : undefined,
    q: texte || undefined,
    tri: typeof tri === "string" && TRI.test(tri) ? tri : undefined,
  };
}

export function parametresListe({ page = 1, q, tri }: RechercheListe): string {
  const parametres = new URLSearchParams({ page: String(page) });
  if (q) parametres.set("q", q);
  if (tri) parametres.set("tri", tri);
  return parametres.toString();
}

/** Le classeur Excel : la même recherche que l'écran, toutes les pages. Le chemin peut déjà porter un filtre. */
export const adresseExport = (chemin: string, { q }: RechercheListe): string =>
  q ? `${chemin}${chemin.includes("?") ? "&" : "?"}${new URLSearchParams({ q })}` : chemin;
