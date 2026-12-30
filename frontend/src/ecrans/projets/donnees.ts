import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";
import type { PageListe } from "../../shared/liste/recherche";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import type { EtatDon } from "../dons/donnees";

/** Ce que rend l'API. Voir backend/ugp/vues/projets.py. */
export const ETAPES = ["identification", "financement", "passation", "execution", "reception", "cloture"] as const;
export type Etape = (typeof ETAPES)[number];
export type EtatProjet = "actif" | "suspendu" | "clos" | "annule";

export interface Projet {
  id: string;
  entite_id: string;
  entite_nom: string;
  code: string;
  intitule: string;
  description: string;
  domaine_id: string;
  domaine_nom: string;
  responsable: string;
  date_debut: string;
  date_fin: string;
  etape: Etape;
  statut: EtatProjet;
  /** En devise de référence. Vide : rien n'est réparti, ou un taux de change manque (`taux_manquant`). */
  alloue: string | null;
  paye: string | null;
  taux_financier: string | null;
  /** L'avancement, calculé sur les activités planifiées. Vide entre deux devises sans taux de change. */
  taux_physique: string | null;
  /** Les activités de tous les PTBA approuvés, toutes années confondues. */
  activites: number;
  activites_terminees: number;
  activites_sans_composante: number;
  /** % de la convention déjà traduit en activités. */
  programmation: string | null;
  realise_plan: string | null;
  /** Le coût prévu de ce qui est réalisé, en % de la convention : la dépense attendue. */
  taux_acquis: string | null;
  taux_execution: string | null;
  taux_manquant: boolean;
  feu: { couleur: "rouge" | "orange" | "vert"; mot: string; raisons: string[] };
  /** Seulement pour la frise (`?jalons=1`). */
  jalons?: Jalon[];
}

/** Ce que la base exige avant l'étape « exécution ». Voir backend/ugp/vues/mise_en_place.py. */
export interface MiseEnPlace {
  coordonnateur: boolean;
  compte: boolean;
  prealables: number;
  prealables_ouverts: number;
  prete: boolean;
  reprise_motif: string;
}
export const FONCTIONS = ["coordonnateur", "finances", "passation", "suivi_evaluation", "technique", "comite_president", "comite_membre"] as const;
export interface Membre {
  id: string;
  nom: string;
  fonction: (typeof FONCTIONS)[number];
  date_debut: string;
  date_fin: string | null;
}
export interface CompteProjet {
  id: string;
  intitule: string;
  banque: string;
  devise: string;
  /** Les quatre derniers caractères : le numéro entier n'est jamais gardé. */
  numero_fin: string;
  ouvert_le: string;
  ferme_le: string | null;
}
/** Les étapes atteintes une fois le projet mis en place. */
export const enExecution = (p: Pick<Projet, "etape">) => ETAPES.indexOf(p.etape) >= ETAPES.indexOf("execution");

export interface Jalon {
  id: string;
  intitule: string;
  etape: Etape;
  date_prevue: string;
  date_reelle: string | null;
}

export interface Financement {
  id: string;
  don_id: string;
  don_code: string;
  don_intitule: string;
  don_statut: EtatDon;
  devise: string;
  montant_alloue: string;
  /** L'accord exige l'avis du bailleur sur le plan annuel. */
  avis_ptba: boolean;
  engage: string;
  paye: string;
}

/** Une composante de la convention, dans la devise de son don. */
export interface Composante {
  id: string;
  don_id: string;
  don_code: string;
  devise: string;
  numero: number;
  intitule: string;
  montant: string;
  activites: number;
  activites_terminees: number;
  programme: string;
  a_programmer: string;
  paye: string;
  taux_physique: string | null;
  taux_financier: string | null;
}

export interface MiseAJour {
  id: string;
  annee: number;
  trimestre: number;
  statut: "brouillon" | "soumis" | "valide" | "rejete";
  /** Calculé par le serveur, jamais saisi. */
  avancement_global: string | null;
  realisations: string;
  difficultes: string;
}

/** Une ligne de la liste de tous les projets. */
export interface MiseAJourDeProjet extends MiseAJour {
  projet_id: string;
  projet_code: string;
  projet_intitule: string;
  entite_nom: string;
}

export interface LigneActivite {
  cle_activite: string;
  numero: number;
  intitule: string;
  /** Le dernier pourcentage validé avant ce trimestre. */
  avant: string;
  realise: string;
  commentaire: string;
  /** Retirée du PTBA par une révision, après la saisie. */
  hors_plan: boolean;
  /** Avec une quantité prévue, on saisit le cumul fait et le pourcentage se calcule. Tout est vide sinon. */
  unite: string | null;
  quantite_prevue: string | null;
  quantite: string | null;
  quantite_avant: string | null;
}

/** La page d'un trimestre. `id` et `statut` sont vides tant que rien n'est enregistré : les pourcentages sont proposés. */
export interface PageTrimestre extends Omit<MiseAJourDeProjet, "id" | "statut"> {
  id: string | null;
  statut: MiseAJour["statut"] | null;
  projet_statut: EtatProjet;
  entite_id: string;
  motif: string;
  cree_par: string | null;
  cree_par_nom: string;
  soumis_le: string | null;
  decide_par_nom: string;
  decide_le: string | null;
  ptba_approuve: boolean;
  activites: LigneActivite[];
  /** Les indicateurs du projet : le départ, la cible en vigueur, la mesure validée et la valeur de ce trimestre. */
  indicateurs: LigneIndicateur[];
  avant: { avancement_global: string | null; annee: number; trimestre: number } | null;
}

/** La ligne d'un indicateur dans la mise à jour trimestrielle. */
export interface LigneIndicateur {
  indicateur_id: string;
  numero: number;
  intitule: string;
  unite: string;
  depart: string;
  cible: string | null;
  /** La dernière mesure d'une mise à jour validée. */
  mesure: string | null;
  annee_mesure: number | null;
  trimestre_mesure: number | null;
  /** Ce que porte cette mise à jour ; vide : rien de saisi. */
  valeur: string | null;
}

export interface Trimestre {
  annee: number;
  trimestre: number;
}

/** Les trimestres du projet déjà commencés, du plus récent au plus ancien. */
export function trimestresCommences(debut: string, fin: string, jour: string): Trimestre[] {
  const rang = (iso: string) => Number(iso.slice(0, 4)) * 4 + Math.floor((Number(iso.slice(5, 7)) - 1) / 3);
  const dernier = Math.min(rang(jour), rang(fin));
  return Array.from({ length: Math.max(0, dernier - rang(debut) + 1) }, (_, i) => dernier - i).map((r) => ({
    annee: Math.floor(r / 4),
    trimestre: (r % 4) + 1,
  }));
}

/** Le trimestre fini le plus récent qui manque encore ; à défaut, le plus récent. */
export function trimestrePropose(manquants: Trimestre[], jour: string): Trimestre | undefined {
  const courant = { annee: Number(jour.slice(0, 4)), trimestre: Math.floor((Number(jour.slice(5, 7)) - 1) / 3) + 1 };
  return manquants.find((m) => m.annee !== courant.annee || m.trimestre !== courant.trimestre) ?? manquants[0];
}

/** Fermé pour de bon : le projet et ses jalons ne changent plus. */
export const ferme = (projet: Projet): boolean => projet.statut === "clos" || projet.statut === "annule";

export type EtatJalon = "fait" | "retard" | "a_venir";
export const etatJalon = (jalon: Jalon, jour: string): EtatJalon =>
  jalon.date_reelle ? "fait" : jalon.date_prevue < jour ? "retard" : "a_venir";

/** Ce que la personne peut faire ici. Le serveur revérifie tout. */
export function useDroitsProjets() {
  const { data: moi } = useMoi();
  const centrale = moi?.centrale ?? false;
  return {
    centrale,
    /** Valider une mise à jour : la centrale, jamais celui qui l'a préparée. */
    valide: centrale && aRole(moi, "gestionnaire", "decideur"),
    estMoi: (compte: string | null) => moi?.id === compte,
    /** Créer, modifier, répartir : la gestion centrale. */
    ecrit: centrale && aRole(moi, "gestionnaire"),
    /** Jalons et pièces : ceux qui mènent le projet. */
    saisit: (projet: Pick<Projet, "entite_id">) => moi?.entite_id === projet.entite_id && aRole(moi, "gestionnaire", "responsable_entite", "point_focal"),
    /** Une convention avec un partenaire engage l'entité : son responsable la dépose. */
    engage: (projet: Pick<Projet, "entite_id">) => moi?.entite_id === projet.entite_id && aRole(moi, "gestionnaire", "responsable_entite"),
  };
}

export const cheminJalons = (projet: Projet) => `/projets/${projet.id}/jalons`;
export const cheminComposantes = (projet: Pick<Projet, "id">) => `/projets/${projet.id}/composantes`;

/** Un indicateur de résultats : départ figé, cible en vigueur, dernière mesure d'une mise à jour validée. */
export interface Indicateur {
  id: string;
  projet_id: string;
  composante_id: string | null;
  numero: number;
  intitule: string;
  unite: string;
  depart: string;
  cible: string | null;
  cible_le: string | null;
  mesure: string | null;
  annee_mesure: number | null;
  trimestre_mesure: number | null;
}

export const cheminIndicateurs = (projet: Pick<Projet, "id">) => `/indicateurs?projet=${projet.id}`;
export const cheminMisesAJour = (projet: Projet) => `/rapports?projet=${projet.id}`;

export const useJalons = (projet: Projet) =>
  useQuery({
    queryKey: ["liste", cheminJalons(projet)],
    queryFn: ({ signal }) => appeler<Jalon[]>(cheminJalons(projet), { signal }),
  });

export const useComposantes = (projet: Pick<Projet, "id">) =>
  useQuery({
    queryKey: ["liste", cheminComposantes(projet)],
    queryFn: ({ signal }) => appeler<PageListe<Composante>>(cheminComposantes(projet), { signal }),
  });

/** Des plus récentes aux plus anciennes. */
export const useMisesAJour = (projet: Projet) =>
  useQuery({
    queryKey: ["liste", cheminMisesAJour(projet)],
    queryFn: ({ signal }) => appeler<PageListe<MiseAJour>>(cheminMisesAJour(projet), { signal }),
  });
