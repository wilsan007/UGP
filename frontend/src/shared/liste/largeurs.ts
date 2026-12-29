import { useState } from "react";

/** La largeur des colonnes d'une liste, en pixels, mémorisée dans CE navigateur. */
export type Largeurs = Record<string, number>;

export const LARGEUR_MIN = 64;
export const LARGEUR_MAX = 800;
export const LARGEUR_PAS = 16;
/** Quand la largeur d'une colonne automatique ne se mesure pas. */
export const LARGEUR_DEFAUT = 160;

export const bornerLargeur = (n: number) => Math.min(LARGEUR_MAX, Math.max(LARGEUR_MIN, Math.round(n)));

const memoire = (liste: string) => `ugp.largeurs.${liste}`;

/** Ce qui est mémorisé et a un sens ; une mémoire absente, refusée ou abîmée ne vaut rien. */
export function lireLargeurs(liste: string): Largeurs {
  try {
    const brut = JSON.parse(window.localStorage.getItem(memoire(liste)) ?? "{}") as unknown;
    if (typeof brut !== "object" || brut === null) return {};
    return Object.fromEntries(
      Object.entries(brut).filter(
        (e): e is [string, number] => typeof e[1] === "number" && e[1] >= LARGEUR_MIN && e[1] <= LARGEUR_MAX,
      ),
    );
  } catch {
    return {};
  }
}

function ecrireLargeurs(liste: string, largeurs: Largeurs) {
  try {
    if (Object.keys(largeurs).length === 0) window.localStorage.removeItem(memoire(liste));
    else window.localStorage.setItem(memoire(liste), JSON.stringify(largeurs));
  } catch {
    // Le réglage vaut alors pour cette visite seulement.
  }
}

export function useLargeurs(liste: string) {
  const [etat, definirEtat] = useState(() => ({ liste, largeurs: lireLargeurs(liste) }));
  if (etat.liste !== liste) definirEtat({ liste, largeurs: lireLargeurs(liste) });

  const changer = (suite: (anciennes: Largeurs) => Largeurs) =>
    definirEtat((e) => {
      const largeurs = suite(e.largeurs);
      ecrireLargeurs(e.liste, largeurs);
      return { liste: e.liste, largeurs };
    });

  return {
    largeurs: etat.largeurs,
    /** `null` rend la colonne à sa largeur automatique. */
    regler: (colonne: string, largeur: number | null) =>
      changer((anciennes) => {
        const suivantes = { ...anciennes };
        if (largeur === null) delete suivantes[colonne];
        else suivantes[colonne] = bornerLargeur(largeur);
        return suivantes;
      }),
    retablir: () => changer(() => ({})),
  };
}
