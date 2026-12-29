import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import type { PageListe } from "../../shared/liste/recherche";
import type { RechercheListe } from "../../shared/liste/recherche";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";

/** Ce que rend l'API. Voir backend/ugp/vues/ptba.py. Les montants sont des chaînes exactes. */
export type EtatPtba = "brouillon" | "soumis" | "approuve" | "rejete" | "remplace";
export type EtatActivite = "non_commence" | "en_cours" | "termine" | "en_retard";

export interface Ptba {
  id: string;
  projet_id: string;
  projet_code: string;
  projet_intitule: string;
  entite_nom: string;
  annee: number;
  version: number;
  statut: EtatPtba;
  motif: string;
  soumis_le: string | null;
  decide_le: string | null;
}

export interface Activite {
  id: string;
  /** La même d'une version à l'autre : les dépenses la suivent. */
  cle: string;
  numero: number;
  intitule: string;
  responsable: string;
  don_id: string;
  don_code: string;
  don_intitule: string;
  trimestre_debut: number;
  trimestre_fin: number;
  budget: string;
  devise: string;
  engage: string;
  paye: string;
  reste: string;
  taux_depense: string | null;
  realise: string;
  etat: EtatActivite;
  /** Son poids dans l'avancement, de 1 à 10, sans rapport avec son budget. */
  importance: number;
  composante_id: string | null;
  /** « 1. Infrastructures ». */
  composante: string | null;
  /** Ce qu'elle doit produire (« 20 », « forages ») ; vides : elle se mesure en pourcentage. */
  unite: string | null;
  quantite: string | null;
  /** Le cumul fait, au dernier trimestre validé. */
  quantite_realisee: string | null;
  /** Son budget × son % réalisé : ce que le travail fait devait coûter. */
  attendu: string;
  paye_plus_que_realise: boolean;
  /** Par rapport à la version révisée (`comparee_a`) ; `avant` ne porte que ce qui a changé. */
  changement?: "ajoutee" | "modifiee" | null;
  avant?: Partial<Pick<Activite, "intitule" | "responsable" | "don_id" | "don_code" | "trimestre_debut" | "trimestre_fin" | "budget" | "devise" | "importance" | "composante_id" | "composante" | "unite" | "quantite">>;
}

export interface Total {
  devise: string;
  budget: string;
  engage: string;
  paye: string;
  reste: string;
  attendu: string;
  taux_execution: string | null;
  realise: string | null;
}

/** Un avis attendu ou rendu : le comité de pilotage (`don_id` vide), ou le bailleur d'un don. */
export interface AvisPtba {
  don_id: string | null;
  don_code: string | null;
  /** Vide : attendu. */
  avis: "favorable" | "defavorable" | null;
  rendu_le: string | null;
  motif: string;
  document_id: string | null;
  document_nom: string | null;
}

export interface DetailPtba extends Ptba {
  activites: Activite[];
  /** Le comité d'abord, puis les bailleurs. Un plan ne s'approuve que tous favorables. */
  avis: AvisPtba[];
  totaux: Total[];
  /** Vide si tout est déjà dans la devise de référence, ou si un taux de change manque (`taux_manquant`). */
  total_reference: Total | null;
  taux_manquant: boolean;
  comparee_a: number | null;
  retirees: Activite[];
}

export interface RecherchePtba extends RechercheListe {
  projet?: string | undefined;
  annee?: number | undefined;
  version?: number | undefined;
  /** La vue du plan ouvert : son tableau, ou le Gantt de ses activités. */
  vue?: "tableau" | "gantt" | undefined;
}

export const enCours = (ptba: Ptba): boolean => ptba.statut === "brouillon" || ptba.statut === "soumis";

/** Approuver ou rejeter : le décideur de la centrale. Le serveur revérifie tout. */
export function useDecide(): boolean {
  const { data: moi } = useMoi();
  return (moi?.centrale ?? false) && aRole(moi, "decideur");
}

/** Toutes les années et versions d'un projet, des plus récentes aux plus anciennes. */
export const useVersions = (projet: string) =>
  useQuery({
    queryKey: ["liste", "/ptba", projet],
    queryFn: ({ signal }) => appeler<PageListe<Ptba>>(`/ptba?projet=${projet}&tri=version`, { signal }),
  });

export const cleDetail = (id: string) => ["liste", `/ptba/${id}`];
export const useDetail = (id: string) =>
  useQuery({ queryKey: cleDetail(id), queryFn: ({ signal }) => appeler<DetailPtba>(`/ptba/${id}`, { signal }) });

const suite = (de: number, a: number) => Array.from({ length: Math.max(0, a - de + 1) }, (_, i) => de + i);

/** Les années à proposer : celles du projet, celles qui ont déjà un plan, l'année en cours et la suivante. */
export function anneesProposees(debut: string, fin: string, versions: Ptba[], courante: number): number[] {
  const annees = new Set([...suite(Number(debut.slice(0, 4)), Number(fin.slice(0, 4))), ...versions.map((v) => v.annee), courante, courante + 1]);
  return [...annees].sort((a, b) => b - a);
}
