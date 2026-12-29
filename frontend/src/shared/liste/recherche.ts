/** L'état d'une liste, écrit dans l'adresse : une page se partage et se retrouve à l'identique. */

/** Fixé par le serveur (backend/ugp/liste.py, TAILLE_PAGE). */
export const PAR_PAGE = 50;

/** Un filtre de colonne s'écrit `filtre.<colonne>=valeur` dans l'adresse (le préfixe fait partie de la clé). */
export const FILTRE_PREFIXE = "filtre.";
export const FILTRE_MAX = 40;

export interface RechercheListe {
  page?: number | undefined;
  /** Le texte cherché. */
  q?: string | undefined;
  /** Un tri de la liste fermée du serveur ; absent : l'ordre naturel de la liste. */
  tri?: string | undefined;
  /** Le regroupement choisi à l'écran (`entite`, `etape`…) ; le serveur n'en sait rien. */
  groupe?: string | undefined;
  /** Les filtres de colonne, `filtre.<colonne>` (le préfixe compris) : la valeur est dans l'adresse. */
  [cle: `filtre.${string}`]: string | undefined;
}

/** Ce que le serveur répond à toute demande de liste. */
export interface PageListe<T> {
  lignes: T[];
  total: number;
}

const TRI = /^[a-z][a-z0-9_]*$/;
const NOM_FILTRE = /^[a-z][a-z0-9_]*$/;
/** Le serveur ne lit pas au-delà. */
export const Q_MAX = 100;

/** La valeur d'un filtre lue dans l'adresse : un texte, ou un nombre que le routeur a lu comme tel. */
const valeurFiltre = (brut: unknown): string =>
  typeof brut === "number" ? String(brut) : typeof brut === "string" ? brut.trim().slice(0, FILTRE_MAX) : "";

/**
 * Ne garde de l'adresse que ce qui a un sens. Chaque champ est toujours présent : le routeur fusionne
 * la recherche brute avec ce résultat, une valeur invalide doit donc être écrasée.
 */
export function validerRecherche(brut: Record<string, unknown>): RechercheListe {
  const { page, q, tri, groupe } = brut;
  // Le routeur lit `?q=2026` comme un nombre : c'est pourtant bien un texte cherché.
  const texte = typeof q === "number" ? String(q) : typeof q === "string" ? q.trim().slice(0, Q_MAX) : "";
  const resultat: RechercheListe = {
    page: typeof page === "number" && Number.isSafeInteger(page) && page > 1 ? page : undefined,
    q: texte || undefined,
    tri: typeof tri === "string" && TRI.test(tri) ? tri : undefined,
    groupe: typeof groupe === "string" && NOM_FILTRE.test(groupe) ? groupe.slice(0, FILTRE_MAX) : undefined,
  };
  for (const [cle, valeur] of Object.entries(brut)) {
    if (!cle.startsWith(FILTRE_PREFIXE)) continue;
    const nom = cle.slice(FILTRE_PREFIXE.length);
    const lue = valeurFiltre(valeur);
    if (NOM_FILTRE.test(nom) && lue) resultat[`${FILTRE_PREFIXE}${nom}`] = lue;
  }
  return resultat;
}

/** Les filtres actifs : `[colonne, valeur]`, dans l'ordre de l'adresse. */
export function filtresActifs(recherche: RechercheListe): [string, string][] {
  return Object.entries(recherche)
    .filter(([cle, valeur]) => cle.startsWith(FILTRE_PREFIXE) && typeof valeur === "string" && valeur !== "")
    .map(([cle, valeur]) => [cle.slice(FILTRE_PREFIXE.length), valeur as string]);
}

/** Pose ou efface un filtre de colonne ; changer un filtre ramène à la première page. */
export function avecFiltre(recherche: RechercheListe, colonne: string, valeur: string): RechercheListe {
  return { ...recherche, [`${FILTRE_PREFIXE}${colonne}`]: valeur || undefined, page: undefined };
}

/** La même liste sans aucun filtre de colonne (la recherche, le tri et le regroupement restent). */
export function sansFiltres(recherche: RechercheListe): RechercheListe {
  const reste: RechercheListe = { page: undefined, q: recherche.q, tri: recherche.tri, groupe: recherche.groupe };
  return reste;
}

export function parametresListe(recherche: RechercheListe): string {
  const { page = 1, q, tri } = recherche;
  const parametres = new URLSearchParams({ page: String(page) });
  if (q) parametres.set("q", q);
  if (tri) parametres.set("tri", tri);
  for (const [colonne, valeur] of filtresActifs(recherche)) parametres.set(`${FILTRE_PREFIXE}${colonne}`, valeur);
  return parametres.toString();
}

/** Le classeur Excel : la même recherche et les mêmes filtres que l'écran, toutes les pages. */
export function adresseExport(chemin: string, recherche: RechercheListe): string {
  const parametres = new URLSearchParams();
  if (recherche.q) parametres.set("q", recherche.q);
  for (const [colonne, valeur] of filtresActifs(recherche)) parametres.set(`${FILTRE_PREFIXE}${colonne}`, valeur);
  const requete = parametres.toString();
  if (!requete) return chemin;
  return `${chemin}${chemin.includes("?") ? "&" : "?"}${requete}`;
}
