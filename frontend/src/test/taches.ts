/** Une fausse tâche, telle que la rend backend/ugp/vues/taches.py. Données fictives. */
import type { Echange, Tache } from "../ecrans/suivi/donnees";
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
};
export const FAITE: Tache = { ...TACHE, statut: "faite", en_retard: false, evenements: 4, renvois: 1, document_id: "d2", document_nom: "pv-signe.pdf" };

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
    [`/taches/${tache.id}`]: () => ({ corps: tache }),
    [`/taches/${tache.id}/evenements`]: page(ECHANGES),
  };
}
