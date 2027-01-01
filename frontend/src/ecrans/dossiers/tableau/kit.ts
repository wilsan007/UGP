/**
 * Les briques d'apparence du tableau dynamique, calquées sur celles de Compta (elles-mêmes calquées sur
 * Wadashaqayn) : les hauteurs fixes — c'est ce qui garde les deux panneaux alignés au pixel —, la palette des
 * bandes et l'encre d'une couleur. Aucune couleur en dur : des jetons, définis dans `financement.css`.
 */
export const LIGNE_H = 64;
export const BANDE_H = 44;
export const TETE_H = 52;
/** Le tableau occupe la hauteur d'écran restante, 420 px au moins (comme dans Compta). */
export const PANEL_H = "max(420px, calc(100dvh - 290px))";
export const COLONNE_ACTION = 140;

/** Six teintes pour les bandes de groupe ; la même chaîne donne toujours la même. */
export const TEINTES = ["var(--dyn-t1)", "var(--dyn-t2)", "var(--dyn-t3)", "var(--dyn-t4)", "var(--dyn-t5)", "var(--dyn-t6)"];

export function teinte(cle: string): string {
  let h = 7;
  for (const c of cle) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return TEINTES[h % TEINTES.length] as string;
}

/** La couleur d'une bande, rapprochée du texte du thème : lisible en clair comme en sombre. */
export const encre = (couleur: string) => `color-mix(in srgb, ${couleur} 80%, var(--ink))`;
/** Le fond d'une bande : sa couleur à 12 % dans la carte. */
export const fondBande = (couleur: string) => `color-mix(in srgb, ${couleur} 12%, var(--card))`;
/** Le fond d'une ligne choisie : la couleur de la marque à 12 %. */
export const fondChoisi = "color-mix(in srgb, var(--brand) 12%, transparent)";
