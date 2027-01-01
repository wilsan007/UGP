/** Un faux don et ses listes, tels que les rend backend/ugp/vues/dons.py. Données fictives. */
import type { Don } from "../ecrans/dons/donnees";
import type { FauxServeur } from "./serveur";

export const DON: Don = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "DON-1",
  intitule: "Eau potable",
  donateur_id: "22222222-2222-4222-8222-222222222222",
  donateur_nom: "Fonds fictif",
  nature: "financier",
  devise: "USD",
  montant_initial: "900.00",
  date_signature: "2026-01-02",
  date_debut: "2026-01-10",
  date_fin: "2027-06-30",
  statut: "actif",
  montant: "1000.00",
  date_fin_courante: "2027-12-31",
  recu: "600.00",
  alloue: "700.00",
  engage: "150.00",
  paye: "50.50",
  dossier_id: null,
  sans_dossier_motif: "Antérieur aux dossiers",
  accord_bailleur: "jamais",
  accord_seuil: null,
  engage_direct: "0.00",
  ugp: "UGP Eau",
  agence_execution: "",
};

export const DONATEURS = [
  { id: DON.donateur_id, code: "FF", nom: "Fonds fictif", type: "fondation", pays: "FR", contact: "", actif: true },
  { id: "33333333-3333-4333-8333-333333333333", code: "BM", nom: "Banque fictive", type: "multilateral", pays: null, contact: "", actif: false },
];

export const VERSEMENTS = [
  { id: "v1", numero: 1, nature: "versement", date_prevue: "2026-02-01", montant_prevu: "600.00", date_recue: "2026-02-03", montant_recu: "600.00", motif: "", reference: "VIR-1" },
  { id: "v2", numero: 2, nature: "versement", date_prevue: "2020-01-01", montant_prevu: "250.50", date_recue: null, montant_recu: null, motif: "", reference: "" },
  { id: "v3", numero: 3, nature: "versement", date_prevue: "2999-01-01", montant_prevu: "100.00", date_recue: null, montant_recu: null, motif: "", reference: "" },
  { id: "v4", numero: 4, nature: "regularisation", date_prevue: "2026-03-01", montant_prevu: "0.00", date_recue: "2026-03-01", montant_recu: "-10.00", motif: "Virement rejeté", reference: "" },
];

const page = (lignes: unknown[]) => () => ({ corps: { lignes, total: lignes.length } });

export function listesDons(don: Don = DON, autres: FauxServeur["listes"] = {}): FauxServeur["listes"] {
  const base = `/dons/${don.id}`;
  return {
    "/dons": page([don]),
    "/devises": page([
      { code: "DJF", nom: "Franc Djibouti", decimales: 0 },
      { code: "USD", nom: "Dollar", decimales: 2 },
    ]),
    "/donateurs": (r) => page(DONATEURS.filter((d) => r.get("actif") !== "1" || d.actif))(),
    [base]: () => ({ corps: don }),
    [`${base}/allocations`]: page([
      { id: "a1", projet_id: "44444444-4444-4444-8444-444444444444", projet_code: "P-1", projet_intitule: "Forages", entite_nom: "Eau", montant_alloue: "700.00", engage: "150.00", paye: "50.50" },
    ]),
    [`${base}/versements`]: () => ({ corps: VERSEMENTS }),
    [`${base}/avenants`]: () => ({ corps: [{ id: "n1", numero: 1, date_avenant: "2026-05-01", montant: "1000.00", date_fin: "2027-12-31", motif: "Prolongation" }] }),
    [`${base}/obligations`]: () => ({
      corps: [
        { id: "o1", intitule: "Rapport annuel", echeance: "2020-01-31", remplie_le: null },
        { id: "o2", intitule: "Audit", echeance: "2026-01-31", remplie_le: "2026-01-15" },
      ],
    }),
    "/documents": page([{ id: "p1", type: "convention", nom: "Convention signée.pdf", taille: 2_621_440 }]),
    ...autres,
  };
}
