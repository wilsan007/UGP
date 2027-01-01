/** Un faux projet et ses listes, tels que les rend backend/ugp/vues/projets.py. Données fictives. */
import type { Composante, Jalon, Projet } from "../ecrans/projets/donnees";
import { DON } from "./dons";
import type { FauxServeur } from "./serveur";

export const JALONS: Jalon[] = [
  { id: "j1", intitule: "Étude", etape: "passation", date_prevue: "2024-03-01", date_reelle: "2024-03-15" },
  { id: "j2", intitule: "Livraison", etape: "execution", date_prevue: "2024-06-30", date_reelle: null },
  { id: "j3", intitule: "Réception", etape: "reception", date_prevue: "2999-01-01", date_reelle: null },
];

export const PROJET: Projet = {
  id: "44444444-4444-4444-8444-444444444444",
  entite_id: "e-ministere",
  entite_nom: "Ministère de l'Environnement",
  code: "P-1",
  intitule: "Forages ruraux",
  description: "Vingt forages.",
  domaine_id: "66666666-6666-4666-8666-666666666666",
  domaine_nom: "Eau",
  responsable: "Cheffe de projet",
  date_debut: "2024-01-01",
  date_fin: "2027-12-31",
  etape: "execution",
  statut: "actif",
  alloue: "124404700.00",
  paye: "8974910.00",
  taux_financier: "7.2",
  taux_physique: "35.00",
  activites: 4,
  activites_terminees: 1,
  activites_sans_composante: 0,
  programmation: "70.0",
  realise_plan: "50.0",
  taux_acquis: "9.5",
  taux_execution: "10.3",
  taux_manquant: false,
  feu: { couleur: "rouge", mot: "Critique", raisons: ["Jalon « Livraison » en retard de 900 jours."] },
};

export const COMPOSANTES: Composante[] = [
  {
    id: "c-travaux", don_id: DON.id, don_code: "DON-1", devise: "USD", numero: 1, intitule: "Infrastructures", montant: "500.00", activites: 3,
    activites_terminees: 1, programme: "400.00", a_programmer: "100.00", paye: "40.00", taux_physique: "32.00", taux_financier: "8.0",
  },
  {
    id: "c-formation", don_id: DON.id, don_code: "DON-1", devise: "USD", numero: 2, intitule: "Formation", montant: "200.00", activites: 1,
    activites_terminees: 0, programme: "50.00", a_programmer: "150.00", paye: "10.50", taux_physique: "12.50", taux_financier: "5.3",
  },
];

export const ENTITES = [
  { id: "e-ministere", code: "ENV", nom: "Ministère de l'Environnement" },
  { id: "77777777-7777-4777-8777-777777777777", code: "SAN", nom: "Ministère de la Santé" },
];

const page = (lignes: unknown[]) => () => ({ corps: { lignes, total: lignes.length } });

/** Deux lignes du journal d'audit d'un projet : une création, une modification. */
export const HISTORIQUE_PROJET = [
  { id: 12, survenu_le: "2026-03-02T09:00:00Z", acteur: "Gestion", adresse_ip: "10.0.0.2", action: "UPDATE",
    table_nom: "projet", objet: "P-1",
    changements: [{ champ: "intitule", avant: "Forages", apres: "Forages ruraux", avant_nom: null, apres_nom: null }] },
  { id: 11, survenu_le: "2026-03-01T08:00:00Z", acteur: "Gestion", adresse_ip: "10.0.0.2", action: "INSERT",
    table_nom: "jalon", objet: "Signature",
    changements: [{ champ: "date_prevue", avant: null, apres: "2027-01-31", avant_nom: null, apres_nom: null }] },
];

export function listesProjets(projet: Projet = PROJET, autres: FauxServeur["listes"] = {}): FauxServeur["listes"] {
  const base = `/projets/${projet.id}`;
  return {
    "/projets": (r) => page([r.get("jalons") === "1" ? { ...projet, jalons: JALONS } : projet])(),
    "/dons": page([DON]),
    "/devises": () => ({
      corps: {
        lignes: [
          { code: "DJF", nom: "Franc Djibouti", decimales: 0 },
          { code: "USD", nom: "Dollar", decimales: 2 },
        ],
        reference: "DJF",
      },
    }),
    "/entites": page(ENTITES),
    "/domaines": page([{ id: projet.domaine_id, code: "EAU", nom: "Eau" }]),
    [base]: () => ({ corps: projet }),
    [`${base}/allocations`]: page([
      { id: "a1", don_id: DON.id, don_code: "DON-1", don_intitule: "Eau potable", don_statut: "actif", devise: "USD", montant_alloue: "700.00", avis_ptba: false, engage: "150.00", paye: "50.50" },
      { id: "a2", don_id: "autre", don_code: "DON-2", don_intitule: "Ancien", don_statut: "clos", devise: "USD", montant_alloue: "0.00", avis_ptba: false, engage: "0.00", paye: "0.00" },
    ]),
    [`${base}/composantes`]: page(COMPOSANTES),
    [`${base}/jalons`]: () => ({ corps: JALONS }),
    [`${base}/historique`]: () => ({ corps: { lignes: HISTORIQUE_PROJET, suite: false } }),
    "/rapports": page([
      { id: "r2", annee: 2026, trimestre: 3, statut: "soumis", avancement_global: "60.00", realisations: "", difficultes: "Pas encore validé" },
      { id: "r1", annee: 2026, trimestre: 2, statut: "valide", avancement_global: "35.00", realisations: "Dix forages", difficultes: "Pluies" },
    ]),
    "/documents": page([]),
    ...autres,
  };
}
