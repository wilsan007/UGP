import { useState } from "react";

/** Les colonnes masquées d'une liste, mémorisées dans CE navigateur. */
const memoire = (liste: string) => `ugp.colonnes.${liste}`;

/** Ce qui est mémorisé et a un sens ; une mémoire absente, refusée ou abîmée ne vaut rien. */
export function lireMasquees(liste: string): string[] {
  try {
    const brut = JSON.parse(window.localStorage.getItem(memoire(liste)) ?? "[]") as unknown;
    return Array.isArray(brut) ? brut.filter((valeur): valeur is string => typeof valeur === "string") : [];
  } catch {
    return [];
  }
}

function ecrireMasquees(liste: string, masquees: string[]) {
  try {
    if (masquees.length === 0) window.localStorage.removeItem(memoire(liste));
    else window.localStorage.setItem(memoire(liste), JSON.stringify(masquees));
  } catch {
    // Le réglage vaut alors pour cette visite seulement.
  }
}

export function useColonnesMasquees(liste: string) {
  const [etat, definirEtat] = useState(() => ({ liste, masquees: lireMasquees(liste) }));
  if (etat.liste !== liste) definirEtat({ liste, masquees: lireMasquees(liste) });

  const changer = (suite: (anciennes: string[]) => string[]) =>
    definirEtat((e) => {
      const masquees = suite(e.masquees);
      ecrireMasquees(e.liste, masquees);
      return { liste: e.liste, masquees };
    });

  return {
    masquees: etat.masquees,
    /** Masque une colonne montrée, ou remontre une colonne masquée. */
    basculer: (colonne: string) =>
      changer((anciennes) =>
        anciennes.includes(colonne) ? anciennes.filter((c) => c !== colonne) : [...anciennes, colonne],
      ),
    toutMontrer: () => changer(() => []),
  };
}
