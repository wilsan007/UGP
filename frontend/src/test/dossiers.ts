/** Un faux dossier de financement, tel que le rend backend/ugp/vues/dossiers.py. Données fictives. */
import type { Dossier, Evenement } from "../ecrans/dossiers/donnees";
import { listesDons } from "./dons";
import type { FauxServeur } from "./serveur";

export const DOSSIER: Dossier = {
  id: "66666666-6666-4666-8666-666666666666",
  code: "FIN-1",
  intitule: "Vaccination",
  nature: "don",
  entite_id: "77777777-7777-4777-8777-777777777777",
  entite_nom: "Santé",
  donateur_id: "22222222-2222-4222-8222-222222222222",
  donateur_nom: "Fonds fictif",
  besoin_id: null,
  besoin_intitule: null,
  devise: "USD",
  montant_demande: "900.00",
  etape: "negociation",
  chez: "bailleur",
  statut: "en_cours",
  signe: false,
  depuis: "2026-02-01",
  jours: 12,
  evenements: 2,
  date_limite: null,
  jours_limite: null,
  conditions_ouvertes: 0,
  don_id: null,
  don_statut: null,
};

const evenement = (numero: number, autres: Partial<Evenement>): Evenement => ({
  id: `e${numero}`,
  numero,
  genre: "franchie",
  etape: "requete",
  chez: "bailleur",
  date_evenement: "2026-01-10",
  note: "",
  reference: "",
  document_id: null,
  document_nom: null,
  montant: null,
  devise: null,
  date_debut: null,
  date_fin: null,
  date_limite: null,
  par_nom: "Amina",
  ...autres,
});
export const EVENEMENTS = [
  evenement(2, { genre: "non_requise", etape: "evaluation", date_evenement: "2026-02-01", note: "Étude déjà faite" }),
  evenement(1, { document_nom: "requete.pdf" }), // le visa et la préparation n'ont pas de trace
];

export function listesDossiers(dossier: Dossier = DOSSIER, evenements = EVENEMENTS, pieces: { id: string; type: string; nom: string; taille: number }[] = []): FauxServeur["listes"] {
  const page = (lignes: unknown[]) => () => ({ corps: { lignes, total: lignes.length } });
  return {
    ...listesDons(),
    "/dossiers": page([dossier]),
    [`/dossiers/${dossier.id}`]: () => ({ corps: dossier }),
    [`/dossiers/${dossier.id}/evenements`]: page(evenements),
    "/documents": page(pieces),
    "/entites": page([{ id: dossier.entite_id, code: "SAN", nom: "Santé", type: "ministere", actif: true }]),
    "/besoins": page([]),
  };
}
