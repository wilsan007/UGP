/** Le code qui suit un code terminé par des chiffres (`F-009` → `F-010`) ; rien sinon. */
export function codeSuivant(code: string): string {
  const [, debut, chiffres] = /^(.*?)([0-9]+)$/.exec(code) ?? [];
  if (debut === undefined || chiffres === undefined) return "";
  // `BigInt` : un code peut dépasser la précision d'un nombre.
  return debut + String(BigInt(chiffres) + 1n).padStart(chiffres.length, "0");
}
