import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import type { Moi } from "../../shared/session/types";
import type { Piece } from "../documents/Pieces";

/** Ce que rend backend/ugp/vues/portefeuille.py : des dons, en devise de référence, avec les mots du tableau de bord. */
export interface Montants {
  accorde: string;
  /** Décaissé, comme au tableau de bord. */
  depense: string;
  prevu: string;
  /** Accordé moins décaissé. */
  reste: string;
}
export interface Bilan extends Montants {
  nombre: number;
  sans_decaissement: number;
  montant_sans_decaissement: string;
}
export type Groupe = Bilan & { nom: string };
export interface DonDuPip extends Montants {
  id: string;
  ligne: number;
  intitule: string;
  donateur: string;
  domaine: string;
  a_verifier: string;
  /** Ce que le fichier ne dit pas : saisi à l'écran, vide tant qu'on ne le sait pas. */
  date_debut: string | null;
  date_fin: string | null;
  ugp: string;
  agence_execution: string;
  /** Depuis le début du don ; le reste en découle. */
  decaisse_cumule: string | null;
}
export interface DonneesPortefeuille {
  devise: string;
  documents: Piece[];
  /** Le classeur dont viennent les chiffres. */
  source: string | null;
  annees: { depense: number[]; prevu: number[] };
  total: Bilan;
  par_donateur: Groupe[];
  par_domaine: Groupe[];
  dons: DonDuPip[];
}

/** La centrale seule : le fichier ne nomme aucun ministère. Le serveur revérifie. */
export const litPortefeuille = (moi: Moi | null | undefined): boolean => !!moi && moi.centrale && aRole(moi, "administrateur", "gestionnaire", "decideur");

/** Compléter un don du PIP : l'administrateur et la gestion centrale. Le serveur revérifie. */
export function useCompletePortefeuille(): boolean {
  const { data: moi } = useMoi();
  return !!moi && moi.centrale && aRole(moi, "administrateur", "gestionnaire");
}

export function useLitPortefeuille(): boolean {
  const { data: moi } = useMoi();
  return litPortefeuille(moi);
}

export const usePortefeuille = () =>
  useQuery({
    queryKey: ["liste", "/portefeuille"],
    queryFn: ({ signal }) => appeler<DonneesPortefeuille>("/portefeuille", { signal }),
  });
