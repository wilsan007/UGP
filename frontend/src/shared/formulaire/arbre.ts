import { useQuery } from "@tanstack/react-query";

import { appeler } from "../api/client";
import { PAR_PAGE } from "../liste/recherche";
import type { PageListe } from "../liste/recherche";
import type { Option, SourceCombo } from "./Combo";

/*
 * LES LISTES QUI SE DÉPLIENT. Les domaines, les entités forment une
 * hiérarchie : on ne montre pas d'emblée les milliers de lignes, mais les classes (1, 2, 3…), et
 * celui qui clique sur une branche voit ce qu'elle contient. Toute liste de plus de
 * `LIMITE` éléments sous un même parent se coupe : un bouton montre le reste.
 */

/** Au-delà, une liste se replie : on en montre autant, et un bouton montre le reste. */
export const LIMITE = 15;

export interface Noeud {
  option: Option;
  parent: string | null;
  selectionnable: boolean;
}

/** Tout le contenu d'une liste hiérarchique, page après page. */
export async function lireTout(source: SourceCombo, signal?: AbortSignal): Promise<Noeud[]> {
  const arbre = source.arbre;
  if (!arbre) return [];
  const jointure = arbre.chemin.includes("?") ? "&" : "?";
  const noeuds: Noeud[] = [];
  for (let page = 1; ; page += 1) {
    const lue = await appeler<PageListe<never>>(`${arbre.chemin}${jointure}page=${page}`, signal ? { signal } : {});
    for (const e of lue.lignes) {
      noeuds.push({ option: source.option(e), parent: arbre.parent(e), selectionnable: arbre.selectionnable?.(e) ?? true });
    }
    if (page * PAR_PAGE >= lue.total) return noeuds;
  }
}

export const useArbre = (source: SourceCombo, actif: boolean) =>
  useQuery({
    queryKey: ["arbre", source.arbre?.chemin],
    queryFn: ({ signal }) => lireTout(source, signal),
    enabled: actif && source.arbre !== undefined,
  });

/** Une ligne de la liste ouverte : un élément, ou le bouton qui montre le reste d'une liste coupée. */
export type Ligne =
  | { genre: "element"; option: Option; niveau: number; enfants: number; deplie: boolean; selectionnable: boolean }
  | { genre: "reste"; cle: string; niveau: number; nombre: number };

/**
 * Les lignes visibles : les racines, et les enfants des seuls éléments dépliés. `tout` : les parents
 * dont la liste n'est plus coupée (le bouton « reste » a été cliqué). Un élément dont le parent
 * n'existe pas dans la liste (parent désactivé, filtré) est traité comme une racine.
 */
export function aplatir(noeuds: Noeud[], ouverts: ReadonlySet<string>, tout: ReadonlySet<string>): Ligne[] {
  const codes = new Set(noeuds.map((n) => n.option.code));
  const enfants = new Map<string, Noeud[]>();
  for (const n of noeuds) {
    const cle = n.parent !== null && codes.has(n.parent) ? n.parent : "";
    enfants.set(cle, [...(enfants.get(cle) ?? []), n]);
  }
  const lignes: Ligne[] = [];
  const poser = (cle: string, niveau: number) => {
    const liste = enfants.get(cle) ?? [];
    const visibles = tout.has(cle) ? liste : liste.slice(0, LIMITE);
    for (const n of visibles) {
      const code = n.option.code;
      const deplie = ouverts.has(code);
      lignes.push({
        genre: "element",
        option: n.option,
        niveau,
        enfants: enfants.get(code)?.length ?? 0,
        deplie,
        selectionnable: n.selectionnable,
      });
      if (deplie) poser(code, niveau + 1);
    }
    if (visibles.length < liste.length) {
      lignes.push({ genre: "reste", cle, niveau, nombre: liste.length - visibles.length });
    }
  };
  poser("", 0);
  return lignes;
}
