import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import type { Chez, EtapeDossier } from "../dossiers/donnees";
import type { EtatProjet, Etape, Projet } from "../projets/donnees";

/** Ce que rend `GET /api/tableau-de-bord` (backend/ugp/vues/tableau.py). Les montants sont des chaînes exactes. */
export interface Chiffres {
  devise: string;
  accorde: string;
  recu: string;
  depense: string;
  reste_a_recevoir: string;
}

export interface LigneProjet {
  id: string;
  code: string;
  intitule: string;
  entite: string;
  etape: Etape;
  statut: EtatProjet;
  taux_physique: string | null;
  activites: number;
  activites_terminees: number;
  taux_financier: string | null;
  taux_manquant: boolean;
  feu: Projet["feu"];
}

export interface Part {
  id: string;
  nom: string;
  devise: string;
  /** Vide quand un taux manque. */
  montant: string | null;
}

export interface Demande {
  id: string;
  numero: string;
  objet: string;
  montant: string;
  devise: string;
  date_operation: string;
}

export interface Saisie {
  projet_id: string;
  annee: number;
  trimestre: number;
}

export interface Plan {
  id: string;
  projet_id: string;
  annee: number;
  version: number;
  statut?: "brouillon" | "soumis" | "rejete";
}

/** Un taux de change employé pour le total converti. Le taux est une chaîne exacte : jamais un nombre. */
export interface TauxApplique {
  devise: string;
  taux: string;
  date_taux: string;
}

export interface Tableau {
  date: string;
  date_taux: string | null;
  perimetre: string;
  devise_reference: string;
  chiffres: Chiffres[];
  total_converti: Chiffres | null;
  /** Les taux employés, pour les devises autres que la devise de référence. */
  taux: TauxApplique[];
  /** Les devises sans taux : tant qu'il en manque une, il n'y a pas de total converti. */
  devises_sans_taux: string[];
  projets: LigneProjet[];
  repartitions: { donateurs: Part[]; ministeres: Part[]; domaines: Part[] };
  ptba: {
    execution: { devise: string; budget: string; paye: string; taux_execution: string | null; realise: string | null }[];
    non_approuves: Required<Plan>[];
  };
  /** Les dossiers en cours, par étape : prêts et dons ne s'additionnent pas. */
  dossiers: { etape: EtapeDossier; dons: number; prets: number }[];
  a_faire: {
    dossiers: { id: string; code: string; intitule: string; etape: EtapeDossier; chez: Chez; jours: number; jours_limite: number | null }[];
    signatures: Demande[];
    paiements: Demande[];
    /** L'accord du bailleur : à demander, ou demandé depuis `jours` jours sans réponse. */
    avis_a_demander: Demande[];
    avis_en_attente: (Demande & { jours: number })[];
    derogations: Demande[];
    demandes_a_finir: Demande[];
    rapports_a_valider: Saisie[];
    mises_a_jour: (Saisie & { statut: "brouillon" | "rejete" | null })[];
    ptba_a_approuver: Plan[];
    ptba_a_finir: Required<Plan>[];
  };
}

/** La clé commence par « liste » : toute écriture réussie ailleurs périme ces chiffres. */
export const useTableau = () =>
  useQuery({
    queryKey: ["liste", "/tableau-de-bord"],
    queryFn: ({ signal }) => appeler<Tableau>("/tableau-de-bord", { signal }),
  });
