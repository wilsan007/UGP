/**
 * Les référentiels qu'un projet de test offre aux critères d'une édition : ses exercices (douze
 * périodes mensuelles chacun), le plan comptable et les tiers. Chaque fabrique rend la réponse d'une
 * liste du faux serveur (`listes`), avec la recherche et la taille de page que le vrai serveur honore.
 */

import { PAR_PAGE } from "../shared/liste/recherche";

const deuxChiffres = (n: number) => String(n).padStart(2, "0");

/** Un exercice de douze périodes mensuelles, qui commence en `moisDebut` de `annee` (juillet : 7). */
export function unExercice(annee: number, moisDebut = 1) {
  const periodes = Array.from({ length: 12 }, (_, i) => {
    const rang = moisDebut - 1 + i;
    const an = annee + Math.floor(rang / 12);
    const mois = (rang % 12) + 1;
    const dernierJour = new Date(Date.UTC(an, mois, 0)).getUTCDate();
    return {
      numero: i + 1,
      debut: `${an}-${deuxChiffres(mois)}-01`,
      fin: `${an}-${deuxChiffres(mois)}-${deuxChiffres(dernierJour)}`,
    };
  });
  return { annee, debut: periodes[0]!.debut, fin: periodes[11]!.fin, periodes };
}

/** La réponse d'une liste paginée : le total est celui de la recherche, la page est coupée à 50 comme au serveur. */
export function pageDe<T>(elements: T[], recherche: URLSearchParams) {
  const debut = (Number(recherche.get("page") ?? 1) - 1) * PAR_PAGE;
  return { total: elements.length, lignes: elements.slice(debut, debut + PAR_PAGE) };
}

/** La liste des exercices du projet, tels que le serveur les rend (le plus récent d'abord). */
export const exercices =
  (...liste: ReturnType<typeof unExercice>[]) =>
  (recherche: URLSearchParams) => ({ corps: pageDe([...liste].sort((a, b) => b.annee - a.annee), recherche) });

export interface CompteDuPlan {
  code: string;
  label: { fr: string; en: string };
  imputable: boolean;
  actif: boolean;
  /** Le code du total qui le contient : le plan s'ouvre en arbre. */
  parent?: string | null;
}

export const PLAN: CompteDuPlan[] = [
  { code: "4", label: { fr: "Comptes de tiers", en: "Third-party accounts" }, imputable: false, actif: true },
  { code: "401", label: { fr: "Fournisseurs", en: "Suppliers" }, imputable: true, actif: true, parent: "4" },
  { code: "411", label: { fr: "Clients", en: "Customers" }, imputable: true, actif: true, parent: "4" },
  { code: "6", label: { fr: "Charges", en: "Expenses" }, imputable: false, actif: true },
  { code: "601", label: { fr: "Achats", en: "Purchases" }, imputable: true, actif: true, parent: "6" },
  { code: "607", label: { fr: "Marchandises", en: "Goods" }, imputable: true, actif: false, parent: "6" },
];

/** Le plan comptable : `?q=` (début du code ou morceau du libellé) et `?filtre.imputable=true`. */
export const plan =
  (comptes: CompteDuPlan[] = PLAN) =>
  (recherche: URLSearchParams) => {
    const cherche = (recherche.get("q") ?? "").toLowerCase();
    const trouves = comptes.filter(
      (c) =>
        (recherche.get("filtre.imputable") !== "true" || c.imputable) &&
        (recherche.get("filtre.actif") !== "true" || c.actif) &&
        (!cherche || c.code.startsWith(cherche) || c.label.fr.toLowerCase().includes(cherche)),
    );
    return { corps: pageDe(trouves, recherche) };
  };

export const TIERS = [
  { code: "T001", nature: "fournisseur", nom: "Société Alpha", actif: true },
  { code: "T002", nature: "fournisseur", nom: "Maison Beta", actif: true },
];

export const tiers = (liste = TIERS) => (recherche: URLSearchParams) => {
  const cherche = (recherche.get("q") ?? "").toLowerCase();
  const trouves = liste.filter((t) => !cherche || t.code.toLowerCase().startsWith(cherche) || t.nom.toLowerCase().includes(cherche));
  return { corps: pageDe(trouves, recherche) };
};
