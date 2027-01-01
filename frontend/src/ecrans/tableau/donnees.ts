import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import type { Chez, EtapeDossier } from "../dossiers/donnees";
import type { EtatProjet, Etape, Projet } from "../projets/donnees";

/** Ce que rend `GET /api/tableau-de-bord` (backend/ugp/vues/tableau.py). Les montants sont des chaînes exactes. */
export interface Chiffres {
  devise: string;
  accorde: string;
  recu: string;
  /** En cours de signature ou signé, pas encore payé. */
  engage: string;
  depense: string;
}

/** L'argent d'un projet, dans une devise. `mobilise` compte aussi ce qu'il a rendu depuis. */
export interface MontantsProjet {
  devise: string;
  mobilise: string;
  decaisse: string;
  /** Rendu par un projet fermé à ses dons : de nouveau libre pour un autre projet. */
  realloue: string;
  reste: string;
}

export interface EnCours {
  devise: string;
  mobilise: string;
  /** Versé par les bailleurs sur les dons qui financent ces projets, chaque don compté une fois. */
  recu: string;
  decaisse: string;
}

interface Requetes {
  nombre: number;
  /** En devise de référence ; vide quand un taux manque. */
  montant: string | null;
}

export interface AVenir {
  /** Vide pour un ministère : la couverture d'un domaine dit ce qu'ont reçu les autres. */
  domaines: { id: string; nom: string; besoin: string; mobilise: string | null; reste: string | null; taux_couverture: string | null }[];
  /** `nom` vide : les besoins nationaux, qu'aucun ministère ne porte. */
  ministeres: { id: string | null; nom: string | null; besoins: { nombre: number; montant: string }; dons: Requetes; prets: Requetes }[];
  besoins: { id: string; intitule: string; domaine: string; domaine_id: string; entite: string | null; annee_debut: number; annee_fin: number; montant: string }[];
  requetes: {
    id: string;
    code: string;
    intitule: string;
    nature: "don" | "pret";
    entite: string;
    donateur: string;
    etape: EtapeDossier;
    montant: string;
    devise: string;
    documents: number;
  }[];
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
  montants: MontantsProjet[];
  /** Les pièces que ce compte peut ouvrir, celles des financements comprises. */
  documents: number;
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

/** Les trois cas les plus pressants d'un point de vigilance, et leur nombre total. */
export interface Vigilances {
  projets: { rouge: number; orange: number; lignes: { id: string; code: string; mot: string }[] };
  versements: ArgentSignale;
  echeances: ArgentSignale;
  dossiers: { nombre: number; lignes: { id: string; code: string; jours: number; jours_limite: number | null }[] };
  paiements: { delai_median: number | null; payes: number; en_attente: number; lignes: { id: string; numero: string; jours: number }[] };
  resultats: { total: number; atteints: number; sans_mesure: number; lignes: { id: string; projet_id: string; code: string; intitule: string }[] };
}

export interface ArgentSignale {
  nombre: number;
  /** En devise de référence ; vide quand un taux manque. */
  montant: string | null;
  lignes: { don_id: string; code: string; jours: number; montant: string; devise: string }[];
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
  /** Les cases que la source ne renseigne pas (dons lus dans un PIP) : inconnues, pas à zéro. */
  non_renseignes: ("recu" | "engage")[];
  projets: LigneProjet[];
  periode: { depuis: number | null; premiere_annee: number | null };
  vigilance: Vigilances;
  a_venir: AVenir;
  en_cours: { chiffres: EnCours[]; total_converti: EnCours | null };
  clos: { chiffres: MontantsProjet[]; total_converti: MontantsProjet | null };
  repartitions: { donateurs: Part[]; ministeres: Part[]; domaines: Part[] };
  ptba: {
    /** Payé sur budget approuvé de l'année, toutes devises converties ; vide si un taux manque. */
    taux_execution: string | null;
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
/** `depuis` : l'année de départ des cases « Accordé », « Reçu » et « Décaissé » ; `null` : tout l'historique. */
export const useTableau = (depuis: number | null = null) =>
  useQuery({
    queryKey: ["liste", "/tableau-de-bord", depuis],
    queryFn: ({ signal }) => appeler<Tableau>(`/tableau-de-bord${depuis === null ? "" : `?depuis=${depuis}`}`, { signal }),
    // Changer de période garde l'écran en place pendant la lecture.
    placeholderData: keepPreviousData,
  });
