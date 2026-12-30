/** Un faux plan annuel et ses listes, tels que les rend backend/ugp/vues/ptba.py. Données fictives. */
import type { Activite, DetailPtba, Ptba } from "../ecrans/ptba/donnees";
import { aujourdhui } from "../shared/dates";
import { DON } from "./dons";
import { listesProjets, PROJET } from "./projets";
import type { FauxServeur } from "./serveur";

export const AN = Number(aujourdhui().slice(0, 4));
export const EUROS = "88888888-8888-4888-8888-888888888888";

export const PLAN: Ptba = {
  id: "99999999-9999-4999-8999-999999999991",
  projet_id: PROJET.id,
  projet_code: "P-1",
  projet_intitule: "Forages ruraux",
  entite_nom: "Ministère de l'Environnement",
  annee: AN,
  version: 1,
  statut: "approuve",
  motif: "",
  soumis_le: "2026-01-10T09:00:00Z",
  decide_le: "2026-01-15T09:00:00Z",
};
export const BROUILLON: Ptba = { ...PLAN, id: "99999999-9999-4999-8999-999999999992", version: 2, statut: "brouillon", soumis_le: null, decide_le: null };

export const ACTIVITES: Activite[] = [
  {
    id: "act-1", cle: "c1", numero: 1, intitule: "Forer", responsable: "Chef", don_id: DON.id, don_code: "DON-1", don_intitule: "Eau potable",
    trimestre_debut: 1, trimestre_fin: 2, budget: "1000.00", devise: "USD", engage: "250.00", paye: "100.00", reste: "650.00",
    taux_depense: "10.0", realise: "40.00", etat: "en_retard", importance: 3, composante_id: "c-travaux", composante: "1. Infrastructures", unite: "forages", quantite: "20.00", quantite_realisee: "8.00", attendu: "400.00", paye_plus_que_realise: false, changement: null, avant: {},
  },
  {
    id: "act-2", cle: "c2", numero: 2, intitule: "Former", responsable: "Cheffe", don_id: EUROS, don_code: "DON-E", don_intitule: "Formation",
    trimestre_debut: 4, trimestre_fin: 4, budget: "300.50", devise: "EUR", engage: "0.00", paye: "0.00", reste: "300.50",
    taux_depense: "0.0", realise: "0.00", etat: "non_commence", importance: 1, composante_id: null, composante: null, unite: null, quantite: null, quantite_realisee: null, attendu: "0.00", paye_plus_que_realise: false, changement: null, avant: {},
  },
];

export const detail = (ptba: Ptba, autres: Partial<DetailPtba> = {}): DetailPtba => ({
  ...ptba,
  activites: ACTIVITES,
  avis: [],
  totaux: [
    { devise: "USD", budget: "1000.00", engage: "250.00", paye: "100.00", reste: "650.00", attendu: "400.00", taux_execution: "10.0", realise: "40.0" },
    { devise: "EUR", budget: "300.50", engage: "0.00", paye: "0.00", reste: "300.50", attendu: "0.00", taux_execution: "0.0", realise: "0.0" },
  ],
  total_reference: { devise: "DJF", budget: "237821.00", engage: "44430.25", paye: "17772.10", reste: "175618.65", attendu: "71088.40", taux_execution: "7.5", realise: "29.9" },
  taux_manquant: false,
  comparee_a: null,
  retirees: [],
  ...autres,
});

/** Les versions d'un projet, la plus récente d'abord, chacune avec son tableau. */
export function listesPtba(versions: DetailPtba[], autres: FauxServeur["listes"] = {}): FauxServeur["listes"] {
  const base = listesProjets();
  return {
    ...base,
    "/projets": () => ({ corps: { lignes: [PROJET], total: 1 } }),
    [`/projets/${PROJET.id}/allocations`]: () => ({
      corps: {
        total: 3,
        lignes: [
          { id: "f1", don_id: DON.id, don_code: "DON-1", devise: "USD", montant_alloue: "2000.00", avis_ptba: false, don_intitule: "Don", don_statut: "actif", engage: "0.00", paye: "0.00" },
          { id: "f2", don_id: EUROS, don_code: "DON-E", devise: "EUR", montant_alloue: "500.00", avis_ptba: false, don_intitule: "Don", don_statut: "actif", engage: "0.00", paye: "0.00" },
          { id: "f3", don_id: "retire", don_code: "DON-RETIRE", devise: "USD", montant_alloue: "0.00", avis_ptba: false, don_intitule: "Don", don_statut: "actif", engage: "0.00", paye: "0.00" },
        ],
      },
    }),
    "/ptba": () => ({ corps: { lignes: versions, total: versions.length } }),
    ...Object.fromEntries(versions.map((v) => [`/ptba/${v.id}`, () => ({ corps: v })])),
    ...autres,
  };
}
