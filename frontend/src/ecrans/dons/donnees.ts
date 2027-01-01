import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";

/** Ce que rend l'API. Voir backend/ugp/vues/dons.py. Les montants sont des chaînes exactes. */
export type EtatDon = "brouillon" | "actif" | "suspendu" | "clos" | "annule";

export interface Don {
  id: string;
  code: string;
  intitule: string;
  donateur_id: string;
  donateur_nom: string;
  nature: "financier" | "en_nature";
  devise: string;
  montant_initial: string;
  date_signature: string | null;
  date_debut: string;
  date_fin: string;
  statut: EtatDon;
  /** La valeur du don : celle du dernier avenant, sinon la valeur initiale. */
  montant: string;
  date_fin_courante: string;
  recu: string;
  /** Pour un ministère, ces trois montants ne portent que sur ses projets : « Votre part ». */
  alloue: string;
  engage: string;
  paye: string;
  /** Le dossier dont le don est né ; sinon, pourquoi il n'en a pas. */
  dossier_id: string | null;
  sans_dossier_motif: string;
  /** Ce que la convention exige avant de payer. */
  accord_bailleur: "jamais" | "seuil" | "toujours";
  accord_seuil: string | null;
  /** Dans l'engagé, ce que le bailleur paiera lui-même : cet argent n'est pas pris sur le reçu. */
  engage_direct: string;
  /** L'unité de gestion en charge, et l'agence d'exécution : vides tant qu'on ne les connaît pas. */
  ugp: string;
  agence_execution: string;
}

export interface Donateur {
  id: string;
  code: string;
  nom: string;
  type: string;
  pays: string | null;
  contact: string;
  actif: boolean;
}

export interface Allocation {
  id: string;
  projet_id: string;
  projet_code: string;
  projet_intitule: string;
  entite_nom: string;
  montant_alloue: string;
  engage: string;
  paye: string;
}

export interface Versement {
  id: string;
  numero: number;
  nature: "versement" | "regularisation";
  date_prevue: string;
  montant_prevu: string;
  date_recue: string | null;
  montant_recu: string | null;
  motif: string;
  reference: string;
  /** Écrite avec un paiement direct du bailleur, jamais à la main. */
  decaissement_id: string | null;
}

export interface Avenant {
  id: string;
  numero: number;
  date_avenant: string;
  montant: string;
  date_fin: string;
  motif: string;
}

export interface Obligation {
  id: string;
  intitule: string;
  echeance: string;
  remplie_le: string | null;
}

/** Un don signé : il se reçoit, se corrige et se modifie par avenant. */
export const enCours = (don: Don): boolean => don.statut === "actif" || don.statut === "suspendu";
/** Fermé pour de bon : on ne lui prévoit plus rien. */
export const ferme = (don: Don): boolean => don.statut === "clos" || don.statut === "annule";

/** Ce que la personne peut faire ici. Le serveur revérifie tout. */
export function useDroitsDons() {
  const { data: moi } = useMoi();
  const centrale = moi?.centrale ?? false;
  return { centrale, ecrit: centrale && aRole(moi, "gestionnaire") };
}

export function useDevises() {
  const requete = useQuery({
    queryKey: ["devises"],
    queryFn: ({ signal }) => appeler<{ lignes: { code: string; nom: string; decimales: number }[]; reference: string }>("/devises", { signal }),
    staleTime: 60 * 60_000,
  });
  const devises = requete.data?.lignes ?? [];
  return { ...requete, devises, reference: requete.data?.reference ?? "", decimales: (code: string) => devises.find((d) => d.code === code)?.decimales ?? 2 };
}
