/** La date du jour dans le fuseau de l'utilisateur, `AAAA-MM-JJ` (jamais en UTC : minuit décale d'un jour). */
export function aujourdhui(maintenant: Date = new Date()): string {
  const deux = (n: number) => String(n).padStart(2, "0");
  return `${maintenant.getFullYear()}-${deux(maintenant.getMonth() + 1)}-${deux(maintenant.getDate())}`;
}

/** Une date du serveur, écrite dans la langue de l'utilisateur : « 15/02/2026 ». */
export const afficherDate = (iso: string, langue: string): string =>
  new Intl.DateTimeFormat(langue, { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${iso}T12:00:00`));

/** Une vraie date `AAAA-MM-JJ` : le 31 février n'existe pas, même si le format est bon. */
export function dateIsoValide(texte: unknown): texte is string {
  if (typeof texte !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texte)) return false;
  const date = new Date(`${texte}T12:00:00`);
  return !Number.isNaN(date.getTime()) && aujourdhui(date) === texte;
}

/** Le jour d'un horodatage du serveur, dans le fuseau de l'utilisateur. */
export const afficherJour = (instant: string, langue: string): string => afficherDate(aujourdhui(new Date(instant)), langue);

/** Un horodatage du serveur, à la minute : « 15/02/2026 09:30 ». */
export const afficherInstant = (instant: string, langue: string): string =>
  `${afficherJour(instant, langue)} ${new Intl.DateTimeFormat(langue, { hour: "2-digit", minute: "2-digit" }).format(new Date(instant))}`;

/**
 * Les jours, en heure locale (repris de compta `lib/dateRange.ts` et `lib/dayMath.ts`).
 *
 * `new Date("2026-09-29")` lit minuit **UTC** : à l'ouest de Greenwich, la date affichée est la
 * veille, et une borne calculée ainsi décale toute une période. Ici, un jour se lit toujours à
 * minuit local et se rend en `AAAA-MM-JJ`, jamais par `toISOString()`.
 */

/** Minuit local d'un jour `AAAA-MM-JJ`. Le jour doit être valide (`dateIsoValide`). */
export function minuitLocal(jour: string): Date {
  const [annee, mois, numero] = jour.split("-").map(Number) as [number, number, number];
  return new Date(annee, mois - 1, numero);
}

/** Le jour suivant : `2026-12-31` → `2027-01-01` ; le 28 février d'une année bissextile → le 29. */
export function jourSuivant(jour: string): string {
  const date = minuitLocal(jour);
  date.setDate(date.getDate() + 1);
  return aujourdhui(date);
}

/** Le nombre de jours de `debut` à `fin` (`fin - debut`), sans passer par UTC. */
export function joursEntre(debut: string, fin: string): number {
  return Math.round((minuitLocal(fin).getTime() - minuitLocal(debut).getTime()) / 86_400_000);
}

/**
 * Les bornes d'une période de jours, `debut` et `fin` **inclus** : minuit local du premier jour, et
 * minuit local du lendemain du dernier — la fin est **exclue**, pour comparer avec `>= debut` et
 * `< fin` sans jamais compter deux fois le jour de la fin.
 */
export function bornesPeriode(debut: string, fin: string): { debut: Date; finExclusive: Date } {
  return { debut: minuitLocal(debut), finExclusive: minuitLocal(jourSuivant(fin)) };
}
