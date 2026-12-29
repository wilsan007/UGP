import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import type { PageListe } from "../../shared/liste/recherche";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import type { Activite, DetailPtba, Ptba } from "../ptba/donnees";

/** Ce que rend l'API. Voir backend/ugp/vues/decaissements.py. Les montants sont des chaînes exactes. */
export type EtatDemande = "brouillon" | "en_signature" | "signe" | "paye" | "rejete" | "annule";

export type Accord = "non_exige" | "a_demander" | "demande" | "obtenu" | "refuse";

/** Une demande d'accord au bailleur, et sa réponse écrite. */
export interface Avis {
  id: string;
  statut: "demande" | "obtenu" | "refuse";
  demande_le: string;
  repondu_le: string | null;
  reference: string;
  motif: string;
  document_id: string | null;
  document_nom: string | null;
}

export interface Demande {
  id: string;
  numero: string;
  entite_id: string;
  entite_nom: string;
  projet_id: string;
  projet_code: string;
  projet_intitule: string;
  don_id: string;
  don_code: string;
  devise: string;
  activite_id: string;
  objet: string;
  beneficiaire: string;
  montant: string;
  date_operation: string;
  statut: EtatDemande;
  /** Ce que le signataire a sous les yeux : la signature le renvoie, la base le compare. */
  empreinte: string | null;
  cree_par: string;
  soumis_le: string | null;
  paye_le: string | null;
  reference_paiement: string;
  motif_annulation: string;
  /** Le bailleur paie lui-même le bénéficiaire. */
  paiement_direct: boolean;
  /** Où en est l'accord du bailleur ; la base le calcule. */
  accord: Accord;
  /** La signature qu'on attend, tant que la demande se signe. */
  etape: string | null;
}

export type CodeControle =
  | "PROJET_ACTIF"
  | "ACTIVITE_PTBA"
  | "BUDGET_ACTIVITE"
  | "CONVENTION_ACTIVE"
  | "PERIODE_CONVENTION"
  | "ALLOCATION"
  | "FONDS_RECUS"
  | "PIECES"
  | "RAPPORT_EN_RETARD";
export type EtatDerogation = "demandee" | "accordee" | "refusee";

export interface Controle {
  code: CodeControle;
  conforme: boolean;
  derogeable: boolean;
  detail: Record<string, string | number | boolean>;
  /** L'état de la dérogation qui vaut pour le montant actuel. */
  derogation: EtatDerogation | null;
}

export interface Derogation {
  id: string;
  controle: CodeControle;
  motif: string;
  montant_vise: string;
  beneficiaire_vise: string;
  objet_vise: string;
  statut: EtatDerogation;
  demande_par: string;
  decide_le: string | null;
  motif_decision: string;
}

export interface EtapeSignature {
  rang: number;
  libelle: string;
  cote: "entite" | "centrale";
  signee: boolean;
}

export interface Signature {
  rang: number;
  nom: string;
  fonction: string;
  approuve: boolean;
  motif: string;
  signe_le: string;
}

export interface FicheDemande extends Demande {
  cree_le: string;
  /** Vide quand la personne n'est pas visible d'ici. */
  cree_par_nom: string;
  activite_numero: number;
  activite_intitule: string;
  ptba_annee: number;
  ptba_version: number;
  /** La signature en cours attend la personne connectée. */
  a_signer: boolean;
  controles: Controle[];
  etapes: EtapeSignature[];
  signatures: Signature[];
  avis: Avis[];
  derogations: Derogation[];
  documents: { id: string; nom: string; type: string; taille: number }[];
}

/** L'accord exigé manque encore. */
export const sansAccord = (d: Demande): boolean => d.accord !== "non_exige" && d.accord !== "obtenu";
/** La prochaine étape est celle de la centrale (sa signature, ou le paiement) : le bailleur répond avant. */
export const attendLeBailleur = (d: FicheDemande): boolean =>
  sansAccord(d) && (d.statut === "signe" || (d.statut === "en_signature" && d.etapes.find((e) => !e.signee)?.cote === "centrale"));

export const cheminDemande = (id: string) => `/decaissements/${encodeURIComponent(id)}`;

/** Les pièces qui justifient un paiement (contrôle `PIECES`), et ce qui peut s'y ajouter. */
const JUSTIFICATIFS = ["facture", "preuve", "pv_reception"];
export const PIECES = [...JUSTIFICATIFS, "autre"];
export const estJustifiee = (d: FicheDemande): boolean => d.documents.some((p) => JUSTIFICATIFS.includes(p.type));

/** Ce qui empêche encore l'envoi. */
export const bloquants = (controles: Controle[]): Controle[] => controles.filter((c) => !c.conforme && c.derogation !== "accordee");

/** Ce que la personne peut faire. Le serveur revérifie tout. */
export function useDroitsDemandes() {
  const { data: moi } = useMoi();
  const centrale = moi?.centrale ?? false;
  const gestion = centrale && aRole(moi, "gestionnaire");
  const decide = centrale && aRole(moi, "decideur");
  const role = aRole(moi, "gestionnaire", "responsable_entite", "point_focal");
  const saisit = (d: Demande) => role && moi?.entite_id === d.entite_id;
  const autreQue = (compte: string) => moi !== undefined && moi !== null && moi.id !== compte;
  return {
    centrale,
    gestion,
    decide,
    /** Préparer une demande : les plans proposés sont ceux de sa propre entité. */
    cree: role,
    signe: gestion || decide || aRole(moi, "responsable_entite"),
    saisit,
    paie: (d: Demande) => gestion && d.statut === "signe" && !sansAccord(d) && autreQue(d.cree_par),
    annule: (d: Demande) =>
      d.statut === "paye"
        ? decide && autreQue(d.cree_par)
        : d.statut === "brouillon"
          ? saisit(d)
          : (d.statut === "en_signature" || d.statut === "signe") && (saisit(d) || gestion || decide),
    /** Accorder ou refuser : ni celui qui la demande, ni celui qui a créé la demande de paiement. */
    deroge: (d: Demande, derogation: Derogation) =>
      decide && d.statut === "brouillon" && derogation.statut === "demandee" && autreQue(derogation.demande_par) && autreQue(d.cree_par),
  };
}

export interface LignePayable {
  activite: Activite;
  annee: number;
}

/** Les activités des plans approuvés d'un projet : les seules qui portent un paiement. */
export const useActivitesPayables = (projet: string) =>
  useQuery({
    queryKey: ["liste", "/ptba", "payables", projet],
    queryFn: async ({ signal }): Promise<LignePayable[]> => {
      const plans = await appeler<PageListe<Ptba>>(`/ptba?payables=1&projet=${projet}`, { signal });
      const details = await Promise.all(plans.lignes.map((p) => appeler<DetailPtba>(`/ptba/${p.id}`, { signal })));
      return details.flatMap((d) => d.activites.map((activite) => ({ activite, annee: d.annee })));
    },
  });
