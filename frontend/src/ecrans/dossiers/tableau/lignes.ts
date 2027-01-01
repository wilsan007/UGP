/**
 * Les lignes du tableau, **une seule liste pour les deux panneaux** (colonnes du dossier à gauche, colonnes
 * d'action à droite), comme dans Compta. Chaque ligne a une hauteur fixe : c'est ce qui garde les deux panneaux
 * alignés au pixel pendant le défilement. Une bande ouvre chaque groupe (le bailleur), la ligne fantôme termine.
 */
import type { Dossier } from "../donnees";
import { BANDE_H, LIGNE_H, teinte } from "./kit";

export type LigneTableau =
  | {
      genre: "bande";
      cle: string;
      groupe: string;
      nom: string;
      couleur: string;
      nombre: number;
      replie: boolean;
      avancement: number | null;
    }
  | { genre: "dossier"; cle: string; dossier: Dossier; couleur: string }
  | { genre: "fantome"; cle: string; index: number };

export const hauteurLigne = (l: LigneTableau) => (l.genre === "bande" ? BANDE_H : LIGNE_H);
export const cleRepli = (groupe: string) => `groupe:${groupe}`;

/** Les bandes suivent l'ordre d'arrivée des dossiers : le premier bailleur vu ouvre le tableau. */
export function construireLignes(
  dossiers: Dossier[],
  replies: ReadonlySet<string>,
  avecFantome: boolean,
): LigneTableau[] {
  const parGroupe = new Map<string, Dossier[]>();
  for (const d of dossiers) {
    const groupe = d.donateur_nom || "—";
    parGroupe.set(groupe, [...(parGroupe.get(groupe) ?? []), d]);
  }
  const lignes: LigneTableau[] = [];
  for (const [groupe, membres] of parGroupe) {
    const connus = membres.map((m) => m.avancement).filter((a): a is number => a !== null && a !== undefined);
    lignes.push({
      genre: "bande",
      cle: `bande:${groupe}`,
      groupe,
      nom: groupe,
      couleur: teinte(groupe),
      nombre: membres.length,
      replie: replies.has(cleRepli(groupe)),
      avancement: connus.length === 0 ? null : Math.round(connus.reduce((a, b) => a + b, 0) / connus.length),
    });
    if (replies.has(cleRepli(groupe))) continue;
    for (const d of membres) lignes.push({ genre: "dossier", cle: d.id, dossier: d, couleur: teinte(groupe) });
  }
  if (avecFantome) lignes.push({ genre: "fantome", cle: "fantome", index: 0 });
  return lignes;
}
