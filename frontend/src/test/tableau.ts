/** Un faux tableau de bord, tel que le rend backend/ugp/vues/tableau.py. Données fictives. */
import type { Tableau } from "../ecrans/tableau/donnees";
import { PROJET } from "./projets";

const RIEN: Tableau["a_faire"] = {
  signatures: [],
  paiements: [],
  avis_a_demander: [],
  avis_en_attente: [],
  derogations: [],
  demandes_a_finir: [],
  rapports_a_valider: [],
  mises_a_jour: [],
  ptba_a_approuver: [],
  ptba_a_finir: [],
  dossiers: [],
};

export const VIDE: Tableau = {
  date: "2026-12-29",
  date_taux: null,
  perimetre: "Tous les ministères",
  devise_reference: "DJF",
  chiffres: [],
  total_converti: null,
  taux: [],
  devises_sans_taux: [],
  projets: [],
  a_venir: { domaines: [], ministeres: [], besoins: [], requetes: [] },
  en_cours: { chiffres: [], total_converti: null },
  clos: { chiffres: [], total_converti: null },
  repartitions: { donateurs: [], ministeres: [], domaines: [] },
  ptba: { execution: [], non_approuves: [] },
  dossiers: [],
  a_faire: RIEN,
};

export const TABLEAU: Tableau = {
  ...VIDE,
  date_taux: "2026-01-01",
  chiffres: [{ devise: "USD", accorde: "1000.00", recu: "600.00", depense: "250.00", reste_a_recevoir: "400.00" }],
  total_converti: { devise: "DJF", accorde: "177721.00", recu: "106632.60", depense: "44430.25", reste_a_recevoir: "71088.40" },
  taux: [{ devise: "USD", taux: "177.721", date_taux: "2026-01-01" }],
  projets: [
    {
      id: PROJET.id,
      code: "P-1",
      intitule: "Forages ruraux",
      entite: "Ministère de l'Eau",
      etape: "execution",
      statut: "actif",
      taux_physique: "35.00",
      activites: 4,
      activites_terminees: 1,
      taux_financier: "7.2",
      taux_manquant: false,
      montants: [{ devise: "USD", mobilise: "900.00", decaisse: "250.00", realloue: "0.00", reste: "650.00" }],
      documents: 3,
      feu: { couleur: "rouge", mot: "Critique", raisons: ["Jalon « Livraison » en retard de 900 jours."] },
    },
  ],
  a_venir: {
    domaines: [{ id: "dom-1", nom: "Eau", besoin: "900000.00", mobilise: "300000.00", reste: "600000.00", taux_couverture: "33.3" }],
    ministeres: [
      { id: "e1", nom: "Ministère de l'Eau", besoins: { nombre: 1, montant: "900000.00" }, dons: { nombre: 1, montant: "177721.00" }, prets: { nombre: 1, montant: null } },
      { id: null, nom: null, besoins: { nombre: 2, montant: "50000.00" }, dons: { nombre: 0, montant: "0" }, prets: { nombre: 0, montant: "0" } },
    ],
    besoins: [{ id: "b1", intitule: "Plan eau", domaine: "Eau", domaine_id: "dom-1", entite: null, annee_debut: 2027, annee_fin: 2029, montant: "900000.00" }],
    requetes: [
      { id: "dos-1", code: "FIN-1", intitule: "Forages", nature: "don", entite: "Ministère de l'Eau", donateur: "Banque fictive", etape: "negociation", montant: "1000.00", devise: "USD", documents: 2 },
    ],
  },
  en_cours: {
    chiffres: [{ devise: "USD", mobilise: "900.00", recu: "600.00", decaisse: "250.00" }],
    total_converti: { devise: "DJF", mobilise: "159948.90", recu: "106632.60", decaisse: "44430.25" },
  },
  repartitions: {
    donateurs: [
      { id: "d1", nom: "Banque fictive", devise: "DJF", montant: "200.00" },
      { id: "d2", nom: "Fonds fictif", devise: "DJF", montant: "50.00" },
      { id: "d3", nom: "Sans taux", devise: "DJF", montant: null },
    ],
    ministeres: [],
    domaines: [],
  },
  ptba: {
    execution: [{ devise: "USD", budget: "1000.00", paye: "100.00", taux_execution: "10.0", realise: "40.0" }],
    non_approuves: [{ id: "p2", projet_id: PROJET.id, annee: 2026, version: 2, statut: "brouillon" }],
  },
  a_faire: {
    ...RIEN,
    signatures: [{ id: "dec-1", numero: "D-2026-00001", objet: "Pompes", montant: "120.00", devise: "USD", date_operation: "2026-12-01" }],
    mises_a_jour: [{ projet_id: PROJET.id, annee: 2026, trimestre: 3, statut: "rejete" }],
    ptba_a_finir: [{ id: "p2", projet_id: PROJET.id, annee: 2026, version: 2, statut: "brouillon" }],
  },
};
