/**
 * Un champ nommé `label.fr` part dans l'objet `label` : c'est ainsi qu'un écran saisit un libellé
 * multilingue sans perdre l'autre langue. Une langue laissée vide ne part pas (le serveur refuse
 * un texte vide).
 */
export function imbriquer(corps: Record<string, unknown>): Record<string, unknown> {
  const sortie: Record<string, unknown> = {};
  for (const [nom, valeur] of Object.entries(corps)) {
    const [groupe = "", cle] = nom.split(".");
    if (cle === undefined) sortie[nom] = valeur;
    else if (valeur !== "") sortie[groupe] = { ...(sortie[groupe] as object | undefined), [cle]: valeur };
  }
  return sortie;
}

/** La valeur d'un champ dans une réponse du serveur, `label.fr` compris. */
export function lireChemin(donnees: Record<string, unknown>, nom: string): unknown {
  const [groupe = "", cle] = nom.split(".");
  if (cle === undefined) return donnees[nom];
  const objet = donnees[groupe];
  return typeof objet === "object" && objet !== null ? ((objet as Record<string, unknown>)[cle] ?? "") : undefined;
}
