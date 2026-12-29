import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";

/** Ce que rend l'API. Voir backend/ugp/vues/dossiers.py. Les montants sont des chaînes exactes. */
export const ETAPES = ["requete", "evaluation", "negociation", "signature", "conseil", "parlement", "promulgation", "entree_vigueur"] as const;
export type EtapeDossier = (typeof ETAPES)[number];
export const NATURES = ["don", "pret"] as const;
export const CHEZ = ["ministere", "centrale", "bailleur", "gouvernement", "parlement", "presidence"] as const;
export type Chez = (typeof CHEZ)[number];
export const STATUTS = ["en_cours", "en_vigueur", "refuse", "abandonne"] as const;
export type StatutDossier = (typeof STATUTS)[number];
export type Genre = "franchie" | "non_requise" | "echange" | "retour" | "refuse" | "abandonne";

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
  don_id: string | null;
  don_statut: string | null;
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
  par_nom: string;
}

/** La pièce sans laquelle une étape ne se franchit pas. Le serveur la vérifie aussi. */
export const PIECE_DE_L_ETAPE: Partial<Record<EtapeDossier, string>> = {
  requete: "requete",
  signature: "convention",
  parlement: "texte_officiel",
  entree_vigueur: "entree_vigueur",
};
/** Les étapes toujours requises. */
export const TOUJOURS_REQUISES: readonly EtapeDossier[] = ["requete", "signature", "entree_vigueur"];
/** Chez qui part le dossier une fois l'étape franchie : proposé, jamais imposé. */
export const CHEZ_APRES: Record<EtapeDossier, Chez> = {
  requete: "bailleur",
  evaluation: "bailleur",
  negociation: "centrale",
  signature: "gouvernement",
  conseil: "parlement",
  parlement: "presidence",
  promulgation: "bailleur",
  entree_vigueur: "centrale",
};

export type EtatEtape = "franchie" | "non_requise" | "en_cours" | "arretee" | "a_venir";

/** L'état de chaque étape : son rang dit si elle est passée, l'historique dit comment et quand. */
export function frise(dossier: Dossier, evenements: Evenement[]): { etape: EtapeDossier; etat: EtatEtape; date: string | null }[] {
  const courante = ETAPES.indexOf(dossier.etape);
  return ETAPES.map((etape, rang) => {
    if (rang < courante || dossier.statut === "en_vigueur") {
      // Le plus récent d'abord : après un retour, c'est le dernier passage qui compte.
      const passage = evenements.find((e) => e.etape === etape && (e.genre === "franchie" || e.genre === "non_requise"));
      return { etape, etat: passage?.genre === "non_requise" ? "non_requise" : "franchie", date: passage?.date_evenement ?? null };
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
