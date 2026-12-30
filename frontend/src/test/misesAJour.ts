/** Une fausse page trimestrielle, telle que la rend backend/ugp/vues/rapports.py (`modele`). Données fictives. */
import type { PageTrimestre } from "../ecrans/projets/donnees";
import { listesProjets, PROJET } from "./projets";
import type { FauxServeur } from "./serveur";

const EN_POURCENT = { unite: null, quantite_prevue: null, quantite: null, quantite_avant: null };
export const VIERGE: PageTrimestre = {
  id: null,
  projet_id: PROJET.id,
  projet_code: "P-1",
  projet_intitule: "Forages ruraux",
  projet_statut: "actif",
  entite_id: PROJET.entite_id,
  entite_nom: "Ministère de l'Environnement",
  annee: 2026,
  trimestre: 3,
  statut: null,
  avancement_global: "35.00",
  realisations: "",
  difficultes: "",
  motif: "",
  cree_par: null,
  cree_par_nom: "",
  soumis_le: null,
  decide_par_nom: "",
  decide_le: null,
  ptba_approuve: true,
  activites: [
    { cle_activite: "c1", numero: 1, intitule: "Forer", avant: "40.00", realise: "40.00", commentaire: "", hors_plan: false, ...EN_POURCENT },
    { cle_activite: "c2", numero: 2, intitule: "Former", avant: "0.00", realise: "0.00", commentaire: "", hors_plan: false, ...EN_POURCENT },
  ],
  indicateurs: [
    {
      indicateur_id: "i1",
      numero: 1,
      intitule: "Taux d'accès à l'eau",
      unite: "%",
      depart: "12.00",
      cible: "75.00",
      mesure: "40.00",
      annee_mesure: 2026,
      trimestre_mesure: 2,
      valeur: null,
    },
  ],
  avant: { avancement_global: "35.00", annee: 2026, trimestre: 2 },
};
export const SOUMISE: PageTrimestre = {
  ...VIERGE,
  id: "r-3",
  statut: "soumis",
  avancement_global: "50.00",
  realisations: "Huit forages",
  difficultes: "Pluies",
  cree_par: "u-focal",
  cree_par_nom: "Focal Test",
  soumis_le: "2026-10-05T08:00:00Z",
  activites: [
    { ...VIERGE.activites[0]!, realise: "30.00", commentaire: "Un forage à refaire" },
    { ...VIERGE.activites[1]!, realise: "12.50" },
  ],
};

export const adresse = (page: PageTrimestre) => `/projets/${PROJET.id}/mise-a-jour?annee=${page.annee}&trimestre=${page.trimestre}`;
export const listesTrimestre = (page: () => PageTrimestre, autres: FauxServeur["listes"] = {}): FauxServeur["listes"] => ({
  ...listesProjets(),
  "/rapports/modele": () => ({ corps: page() }),
  ...autres,
});
