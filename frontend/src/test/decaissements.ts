/** De fausses demandes de paiement, telles que les rend backend/ugp/vues/decaissements.py. Données fictives. */
import type { CodeControle, Controle, FicheDemande } from "../ecrans/decaissements/donnees";
import { DON } from "./dons";
import { PROJET } from "./projets";
import { ACTIVITES, AN, detail, listesPtba, PLAN } from "./ptba";
import type { FauxServeur } from "./serveur";

const DETAILS: Record<CodeControle, Controle["detail"]> = {
  PROJET_ACTIF: { statut: "actif" },
  ACTIVITE_PTBA: { statut_ptba: "approuve", annee: AN },
  BUDGET_ACTIVITE: { reste: "650.00", demande: "120.50" },
  CONVENTION_ACTIVE: { statut: "actif" },
  PERIODE_CONVENTION: { debut: "2026-01-10", fin: "2027-12-31" },
  ALLOCATION: { reste: "700.00", demande: "120.50" },
  FONDS_RECUS: {},
  PIECES: {},
  RAPPORT_EN_RETARD: { trimestre: 3, annee: 2026 },
};
/** Les neuf contrôles ; ceux qu'on change disent en quoi. */
export const controles = (autres: Partial<Record<CodeControle, Partial<Controle>>> = {}): Controle[] =>
  (Object.keys(DETAILS) as CodeControle[]).map((code) => ({
    code,
    conforme: true,
    derogeable: code === "BUDGET_ACTIVITE" || code === "RAPPORT_EN_RETARD",
    detail: DETAILS[code],
    derogation: null,
    ...autres[code],
  }));

export const FACTURE = { id: "p-facture", nom: "Facture 12.pdf", type: "facture", taille: 2048 };

export const BROUILLON: FicheDemande = {
  id: "aaaaaaaa-1111-4111-8111-111111111111",
  numero: "D-2026-00001",
  entite_id: "e-ministere",
  entite_nom: "Ministère de l'Environnement",
  projet_id: PROJET.id,
  projet_code: "P-1",
  projet_intitule: "Forages ruraux",
  don_id: DON.id,
  don_code: "DON-1",
  devise: "USD",
  activite_id: ACTIVITES[0]!.id,
  objet: "Acompte forage",
  beneficiaire: "Fournisseur fictif",
  montant: "120.50",
  date_operation: `${AN}-03-02`,
  statut: "brouillon",
  empreinte: null,
  cree_par: "u-focal",
  soumis_le: null,
  paye_le: null,
  reference_paiement: "",
  motif_annulation: "",
  etape: null,
  paiement_direct: false,
  accord: "non_exige",
  cree_le: "2026-03-01T08:00:00Z",
  cree_par_nom: "Focal Test",
  activite_numero: 1,
  activite_intitule: "Forer",
  ptba_annee: AN,
  ptba_version: 1,
  a_signer: false,
  controles: controles(),
  etapes: [],
  signatures: [],
  avis: [],
  derogations: [],
  documents: [FACTURE],
};

const ETAPES: FicheDemande["etapes"] = [
  { rang: 1, libelle: "Responsable du ministère", cote: "entite", signee: true },
  { rang: 2, libelle: "Gestionnaire", cote: "centrale", signee: false },
  { rang: 3, libelle: "Décideur", cote: "centrale", signee: false },
];
export const EN_SIGNATURE: FicheDemande = {
  ...BROUILLON,
  statut: "en_signature",
  empreinte: "e".repeat(64),
  soumis_le: "2026-03-02T08:00:00Z",
  etape: "Gestionnaire",
  etapes: ETAPES,
  signatures: [{ rang: 1, nom: "Resp Test", fonction: "Secrétaire générale", approuve: true, motif: "", signe_le: "2026-03-03T08:00:00Z" }],
};
export const SIGNEE: FicheDemande = {
  ...EN_SIGNATURE,
  statut: "signe",
  etape: null,
  etapes: ETAPES.map((e) => ({ ...e, signee: true })),
  signatures: ETAPES.map((e) => ({ ...EN_SIGNATURE.signatures[0]!, rang: e.rang, nom: `Signataire ${e.rang}` })),
};

export function listesDemandes(demande: FicheDemande, autres: FauxServeur["listes"] = {}): FauxServeur["listes"] {
  return {
    ...listesPtba([detail(PLAN)]),
    "/decaissements": () => ({ corps: { lignes: [demande], total: 1 } }),
    [`/decaissements/${demande.id}`]: () => ({ corps: demande }),
    "/documents": () => ({ corps: { lignes: demande.documents, total: demande.documents.length } }),
    ...autres,
  };
}
