/** De faux besoins de financement, tels que les rend backend/ugp/vues/referentiels.py. Données fictives. */
import type { Domaines } from "../ecrans/besoins/donnees";
import { listesProjets, PROJET } from "./projets";
import type { FauxServeur } from "./serveur";

export const DOMAINES: Domaines = {
  lignes: [
    { id: PROJET.domaine_id, code: "EAU", nom: "Eau", besoin: "900000000.00", acquis: "300000000.00", a_financer: "600000000.00", taux_couverture: "33.3" },
    { id: "d-san", code: "SAN", nom: "Santé", besoin: "500.00", acquis: null, a_financer: null, taux_couverture: null },
  ],
  taux_manquants: ["EUR"],
};

export const listesBesoins = (autres: FauxServeur["listes"] = {}): FauxServeur["listes"] => ({
  ...listesProjets(),
  "/devises": () => ({ corps: { reference: "DJF", lignes: [{ code: "DJF", nom: "Franc", decimales: 0 }, { code: "USD", nom: "Dollar", decimales: 2 }] } }),
  "/domaines/besoins": () => ({ corps: DOMAINES }),
  "/besoins": () => ({
    corps: { total: 1, lignes: [{ id: "b1", domaine_id: PROJET.domaine_id, entite_id: null, entite_nom: null, annee_debut: 2027, annee_fin: 2029, intitule: "Plan eau", source: "Fictif", montant: "900000000.00", actif: true }] },
  }),
  "/taux": () => ({ corps: { total: 1, lignes: [{ id: "t1", devise: "USD", date_taux: "2026-01-01", taux: "177.7210000000", source: "Banque (fictif)" }] } }),
  ...autres,
});
