import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";

/** Ce que rend l'API. Voir backend/ugp/vues/dossiers.py. Les montants sont des chaînes exactes. */
export const ETAPES = [
  "visa",
  "requete",
  "preparation",
  "evaluation",
  "negociation",
  "approbation",
  "signature",
  "conseil",
  "parlement",
  "promulgation",
  "avis_juridique",
  "entree_vigueur",
] as const;
export type EtapeDossier = (typeof ETAPES)[number];
export const NATURES = ["don", "pret"] as const;
export const CHEZ = ["ministere", "centrale", "bailleur", "gouvernement", "parlement", "presidence"] as const;
export type Chez = (typeof CHEZ)[number];
export const STATUTS = ["en_cours", "en_vigueur", "refuse", "abandonne"] as const;
export type StatutDossier = (typeof STATUTS)[number];
export type Genre = "franchie" | "non_requise" | "echange" | "report" | "retour" | "refuse" | "abandonne";

export interface Dossier {
  id: string;
  code: string;
  intitule: string;
  nature: (typeof NATURES)[number];
  entite_id: string;
  entite_nom: string;
  donateur_id: string;
  donateur_nom: string;
  besoin_id: string | null;
  besoin_intitule: string | null;
  devise: string;
  montant_demande: string;
  /** La prochaine étape à franchir. */
  etape: EtapeDossier;
  chez: Chez;
  statut: StatutDossier;
  signe: boolean;
  depuis: string;
  /** Jours sans événement ; vide pour un dossier terminé. */
  jours: number | null;
  evenements: number;
  /** Pour signer, puis pour entrer en vigueur : au-delà, l'offre ou l'accord du bailleur tombe. */
  date_limite: string | null;
  /** Jours avant cette date, négatifs une fois dépassée. */
  jours_limite: number | null;
  /** Conditions qui empêchent encore l'entrée en vigueur. */
  conditions_ouvertes: number;
  don_id: string | null;
  don_statut: string | null;
  /** Les cases de ce dossier, une par colonne d'action du module (tableau dynamique). */
  actions?: CaseAction[];
  /** La part des actions faites, pondérée par leur poids ; vide tant qu'aucune colonne n'existe. */
  avancement?: number | null;
}

export interface Evenement {
  id: string;
  numero: number;
  genre: Genre;
  etape: EtapeDossier;
  chez: Chez;
  date_evenement: string;
  note: string;
  reference: string;
  document_id: string | null;
  document_nom: string | null;
  montant: string | null;
  devise: string | null;
  date_debut: string | null;
  date_fin: string | null;
  date_limite: string | null;
  par_nom: string;
}

/** La pièce sans laquelle une étape ne se franchit pas. Le serveur la vérifie aussi. */
export const PIECE_DE_L_ETAPE: Partial<Record<EtapeDossier, string>> = {
  requete: "requete",
  approbation: "approbation",
  signature: "convention",
  parlement: "texte_officiel",
  avis_juridique: "avis_juridique",
  entree_vigueur: "entree_vigueur",
};
/** Les étapes toujours requises. */
export const TOUJOURS_REQUISES: readonly EtapeDossier[] = ["requete", "signature", "entree_vigueur"];
/** Les étapes qui fixent une date limite : pour signer, puis pour entrer en vigueur. */
export const FIXE_LA_LIMITE: readonly EtapeDossier[] = ["approbation", "signature"];
/** Une date limite ne se reporte qu'une fois le bailleur engagé. */
export const limiteReportable = (d: Pick<Dossier, "etape" | "signe">) => d.signe || ETAPES.indexOf(d.etape) > ETAPES.indexOf("approbation");
/** Chez qui part le dossier une fois l'étape franchie : proposé, jamais imposé. */
export const CHEZ_APRES: Record<EtapeDossier, Chez> = {
  visa: "centrale",
  requete: "bailleur",
  preparation: "bailleur",
  evaluation: "centrale",
  negociation: "bailleur",
  approbation: "gouvernement",
  signature: "gouvernement",
  conseil: "parlement",
  parlement: "presidence",
  promulgation: "centrale",
  avis_juridique: "bailleur",
  entree_vigueur: "centrale",
};

/** Une case du tableau dynamique : l'action cochée pour ce dossier, avec la pièce qui l'atteste. */
export interface CaseAction {
  action_id: string;
  faite: boolean;
  preuve_id: string | null;
}

/** Une colonne d'action du module : le gestionnaire en crée autant qu'il veut (repris de Compta). */
export interface ActionFinancement {
  id: string;
  numero: number;
  intitule: string;
  poids: number;
  /** Combien de dossiers portent cette action — l'info-bulle de l'en-tête. */
  dossiers: number;
}

export const useActionsFinancement = () =>
  useQuery({
    queryKey: ["liste", "/actions-financement"],
    queryFn: ({ signal }) => appeler<{ lignes: ActionFinancement[]; total: number }>("/actions-financement", { signal }),
  });

export type EtatEtape = "franchie" | "non_requise" | "non_renseignee" | "en_cours" | "arretee" | "a_venir";

/** L'état de chaque étape : son rang dit si elle est passée, l'historique dit comment et quand. */
export function frise(dossier: Dossier, evenements: Evenement[]): { etape: EtapeDossier; etat: EtatEtape; date: string | null }[] {
  const courante = ETAPES.indexOf(dossier.etape);
  return ETAPES.map((etape, rang) => {
    if (rang < courante || dossier.statut === "en_vigueur") {
      // Le plus récent d'abord : après un retour, c'est le dernier passage qui compte.
      const passage = evenements.find((e) => e.etape === etape && (e.genre === "franchie" || e.genre === "non_requise"));
      // Une étape ajoutée après coup n'a pas d'histoire dans un dossier ancien : on le dit, sans rien inventer.
      const sansTrace = !passage && evenements.length > 0;
      return { etape, etat: sansTrace ? "non_renseignee" : passage?.genre === "non_requise" ? "non_requise" : "franchie", date: passage?.date_evenement ?? null };
    }
    const etat = rang > courante ? "a_venir" : dossier.statut === "en_cours" ? "en_cours" : "arretee";
    return { etape, etat, date: null };
  });
}

export const useEvenements = (id: string) =>
  useQuery({
    queryKey: ["liste", `/dossiers/${id}/evenements`],
    queryFn: ({ signal }) => appeler<{ lignes: Evenement[]; total: number }>(`/dossiers/${id}/evenements`, { signal }),
  });
