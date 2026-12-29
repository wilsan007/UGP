import type { Projet } from "./donnees";

const jours = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

export interface Calendrier {
  /** Où tombe une date, de 0 à 100 % de la frise. */
  place: (iso: string) => number;
  annees: { annee: number; place: number }[];
  contient: (iso: string) => boolean;
}

/** L'échelle commune des projets montrés : des années entières, du premier début à la dernière date. */
export function calendrier(projets: Projet[], repereMax = 8): Calendrier {
  const dates = projets.flatMap((p) => [p.date_debut, p.date_fin, ...(p.jalons ?? []).map((j) => j.date_reelle ?? j.date_prevue)]);
  const annees = dates.map((d) => Number(d.slice(0, 4)));
  const premiere = Math.min(...annees);
  const derniere = Math.max(...annees) + 1; // la frise finit au 1er janvier qui suit
  const origine = jours(`${premiere}-01-01`);
  const etendue = jours(`${derniere}-01-01`) - origine;
  const place = (iso: string) => Math.round(((jours(iso) - origine) / etendue) * 10_000) / 100;
  const pas = Math.ceil((derniere - premiere) / repereMax);
  const reperes = Array.from({ length: Math.ceil((derniere - premiere) / pas) }, (_, i) => premiere + i * pas);
  return {
    place,
    annees: reperes.map((annee) => ({ annee, place: place(`${annee}-01-01`) })),
    contient: (iso) => place(iso) >= 0 && place(iso) <= 100,
  };
}
