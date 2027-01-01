/** Une fausse tâche, telle que la rend backend/ugp/vues/taches.py. Données fictives. */
import type { Echange, PlanDuProjet, Tache } from "../ecrans/suivi/donnees";
import { listesProjets, PROJET } from "./projets";
import type { FauxServeur } from "./serveur";

export const TACHE: Tache = {
  id: "88888888-8888-4888-8888-888888888888",
  entite_id: PROJET.entite_id,
  entite_nom: PROJET.entite_nom,
  projet_id: PROJET.id,
  dossier_id: null,
  rattachement: PROJET.code,
  cle_activite: null,
  activite: "Travaux",
  intitule: "Réception des forages",
  piece_attendue: "PV signé",
  condition: null,
  responsable: "Cheffe de projet",
  echeance: "2026-02-01",
  en_retard: true,
  statut: "en_cours",
  chez: "bailleur",
  evenements: 1,
  renvois: 0,
  document_id: null,
  document_nom: null,
  faite_le: null,
  bouge_le: "2026-01-10T08:00:00Z",
  circuit: [
    { cle: "ouverte", fait: true },
    { cle: "echanges", fait: true },
    { cle: "preuve", fait: false },
  ],
  actions: [
    { id: "ac1", numero: 1, intitule: "Préparer le PV", poids: 60, faite: true, faite_le: "2026-01-05T08:00:00Z" },
    { id: "ac2", numero: 2, intitule: "Faire signer", poids: 40, faite: false, faite_le: null },
  ],
  avancement: 60,
};
export const FAITE: Tache = {
  ...TACHE,
  statut: "faite",
  en_retard: false,
  evenements: 4,
  renvois: 1,
  document_id: "d2",
  document_nom: "pv-signe.pdf",
  circuit: [
    { cle: "ouverte", fait: true },
    { cle: "echanges", fait: true },
    { cle: "preuve", fait: true },
  ],
  actions: TACHE.actions.map((action) => ({ ...action, faite: true, faite_le: "2026-01-06T08:00:00Z" })),
  avancement: 100,
};

const echange = (numero: number, autres: Partial<Echange>): Echange => ({
  id: `e${numero}`,
  numero,
  genre: "echange",
  chez: "bailleur",
  note: "Envoyé pour avis",
  document_id: null,
  document_nom: null,
  par_nom: "Amina",
  cree_le: "2026-01-10T08:00:00Z",
  ...autres,
});
export const ECHANGES = [
  echange(3, { genre: "renvoyee", chez: "ministere", note: "Il manque la signature" }),
  echange(2, { genre: "faite", note: "", document_id: "d1", document_nom: "pv.pdf" }),
  echange(1, {}),
];

export function listesTaches(tache: Tache = TACHE): FauxServeur["listes"] {
  const page = (lignes: unknown[]) => () => ({ corps: { lignes, total: lignes.length } });
  return {
    ...listesProjets(),
    "/taches": page([tache]),
    "/taches/bilan": () => ({ corps: { total: 3, faites: 1, a_corriger: 0, en_retard: 1 } }),
    "/taches/activites": page([{ id: "99999999-9999-4999-8999-999999999999", code: "2026-1", intitule: "Travaux" }]),
    "/taches/plan": () => ({ corps: PLAN }),
    [`/taches/${tache.id}`]: () => ({ corps: tache }),
    [`/taches/${tache.id}/evenements`]: page(ECHANGES),
    [`/taches/${tache.id}/historique`]: () => ({ corps: { lignes: HISTORIQUE, suite: false } }),
  };
}

/** Deux lignes du journal d'audit, la plus récente en tête : une création de tâche, un échange noté. */
export const HISTORIQUE = [
  { id: 22, survenu_le: "2026-03-02T09:00:00Z", acteur: "Focal Santé", adresse_ip: "10.0.0.7", action: "INSERT",
    table_nom: "tache_evenement", objet: null,
    changements: [{ champ: "note", avant: null, apres: "Dossier transmis", avant_nom: null, apres_nom: null }] },
  { id: 21, survenu_le: "2026-03-01T08:00:00Z", acteur: "Gestion", adresse_ip: "10.0.0.2", action: "UPDATE",
    table_nom: "tache", objet: "Réception des forages",
    changements: [{ champ: "statut", avant: "a_faire", apres: "en_cours", avant_nom: null, apres_nom: null }] },
];

/** Le plan d'un projet tiré du PTBA : une activité suivie par une tâche, une autre qui reste à reprendre. */
export const PLAN: PlanDuProjet = {
  annees: [
    {
      annee: 2026,
      version: 1,
      faites: 1,
      total: 2,
      activites: [
        {
          cle: "a-1",
          code: "2026-1",
          intitule: "Réception des forages",
          responsable: "Cheffe de projet",
          trimestre_debut: 1,
          trimestre_fin: 2,
          echeance: "2026-06-30",
          taches: [
            {
              id: TACHE.id,
              intitule: TACHE.intitule,
              statut: "en_cours",
              chez: "bailleur",
              echeance: "2026-02-01",
              responsable: "Cheffe de projet",
              en_retard: true,
              document_id: null,
            },
          ],
        },
        {
          cle: "a-2",
          code: "2026-2",
          intitule: "Formation des agents",
          responsable: "Chef de mission",
          trimestre_debut: 3,
          trimestre_fin: 4,
          echeance: "2026-12-31",
          taches: [],
        },
      ],
    },
  ],
  hors_plan: [],
  a_reprendre: 1,
};
