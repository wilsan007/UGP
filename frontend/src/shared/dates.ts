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
