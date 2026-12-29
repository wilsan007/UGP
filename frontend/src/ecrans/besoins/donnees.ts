import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";

/** Ce que rend backend/ugp/vues/referentiels.py. Les montants sont en devise de référence. */
export interface Domaine {
  id: string;
  code: string;
  nom: string;
  besoin: string;
  /** Vide quand un taux de change manque : jamais zéro. */
  acquis: string | null;
  a_financer: string | null;
  taux_couverture: string | null;
}
export interface Domaines {
  lignes: Domaine[];
  taux_manquants: string[];
}
export interface Besoin {
  id: string;
  domaine_id: string;
  /** Le ministère qui l'exprime ; vide : un besoin national. */
  entite_id: string | null;
  entite_nom: string | null;
  annee_debut: number;
  annee_fin: number;
  intitule: string;
  source: string;
  montant: string;
  actif: boolean;
}
export interface Taux {
  id: string;
  devise: string;
  date_taux: string;
  taux: string;
  source: string;
}

export const useDomaines = () =>
  useQuery({
    queryKey: ["liste", "/domaines/besoins"],
    queryFn: ({ signal }) => appeler<Domaines>("/domaines/besoins", { signal }),
  });

/** Domaines, besoins et taux se tiennent par l'administrateur et le gestionnaire de la centrale ; le décideur lit. */
export function useEcritReferentiel(): boolean {
  const { data: moi } = useMoi();
  return !!moi && moi.centrale && aRole(moi, "administrateur", "gestionnaire");
}
