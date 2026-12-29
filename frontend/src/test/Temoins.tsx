/**
 * Des écrans témoins, pour éprouver les briques de liste et de saisie comme un vrai écran les emploie
 * (adresse, faux serveur, droits). Ils n'existent que dans les tests ; leurs données sont fictives.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useSearch,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import { useState } from "react";

import { brancherFraicheur } from "../app/fraicheur";
import { appliquerLangue } from "../i18n";
import { Creation } from "../shared/formulaire/Creation";
import type { ChampSaisie } from "../shared/formulaire/Formulaire";
import { Grille } from "../shared/liste/Grille";
import type { ColonneGrille } from "../shared/liste/Grille";
import { validerRecherche } from "../shared/liste/recherche";
import type { RechercheListe } from "../shared/liste/recherche";
import { useChangerRecherche } from "../shared/liste/useRechercheListe";
import { Montant } from "../shared/ui/Montant";
import type { FauxServeur } from "./serveur";
import { demarrerServeur, unCompte } from "./serveur";

const useListe = () => useSearch({ strict: false }) as RechercheListe;
const choix = (...paires: [string, string][]) => paires.map(([valeur, libelle]) => ({ valeur, libelle }));
const oui = (valeur: boolean) => (valeur ? "Oui" : "Non");

interface Compte {
  code: string;
  label: { fr: string };
  classe: number;
  nature: string;
  sens_normal: string;
  imputable: boolean;
  actif: boolean;
}
const NATURES = choix(["bilan", "Bilan"], ["gestion", "Gestion"]);
const SENS = choix(["debit", "Débit"], ["credit", "Crédit"]);
const libelle = (liste: typeof NATURES, valeur: string) => liste.find((c) => c.valeur === valeur)?.libelle ?? valeur;
const COLONNES_COMPTES: ColonneGrille<Compte>[] = [
  { cle: "code", titre: "Code", tri: "croissant", cellule: (c) => c.code },
  { cle: "libelle", titre: "Libellé", tri: "croissant", cellule: (c) => c.label.fr },
  { cle: "classe", titre: "Classe", cellule: (c) => c.classe },
  { cle: "nature", titre: "Nature", cellule: (c) => libelle(NATURES, c.nature) },
  { cle: "sens_normal", titre: "Sens normal", cellule: (c) => libelle(SENS, c.sens_normal) },
  { cle: "imputable", titre: "Imputable", cellule: (c) => oui(c.imputable) },
  { cle: "actif", titre: "Actif", cellule: (c) => oui(c.actif) },
];
const CHAMPS_COMPTE = [
  { nom: "code", etiquette: "Code", genre: "texte", obligatoire: true, maximum: 20, suivant: true },
  { nom: "label.fr", etiquette: "Libellé", genre: "texte", obligatoire: true, maximum: 255 },
  { nom: "sens_normal", etiquette: "Sens normal", genre: "choix", obligatoire: true, conserve: true, choix: SENS },
  {
    nom: "parent",
    etiquette: "Compte parent",
    genre: "combo",
    conserve: true,
    source: { chemin: "/comptes/", option: (c: Compte) => ({ code: c.code, libelle: c.label.fr }) },
  },
  { nom: "lettrable", etiquette: "Lettrable", genre: "booleen" },
] as ChampSaisie[];

function Comptes() {
  return (
    <>
      <Creation libelle="Nouveau compte" chemin="/comptes/" champs={CHAMPS_COMPTE} />
      <Grille
        legende="Comptes"
        chemin="/comptes/"
        exportation="/exports/comptes.xlsx"
        colonnes={COLONNES_COMPTES}
        identifiant={(c) => c.code}
        chercher="Code ou libellé"
        vide="Aucun élément : créez le premier."
        recherche={useListe()}
        onRecherche={useChangerRecherche()}
      />
    </>
  );
}

interface Tiers {
  code: string;
  nom: string;
  nature: string;
  actif: boolean;
}
const NATURES_TIERS = choix(["fournisseur", "Fournisseur ou prestataire"], ["autre", "Autre"]);
const COLONNES_TIERS: ColonneGrille<Tiers>[] = [
  { cle: "code", titre: "Code", tri: "croissant", cellule: (c) => c.code },
  { cle: "nom", titre: "Nom", cellule: (c) => c.nom },
  { cle: "nature", titre: "Nature", cellule: (c) => libelle(NATURES_TIERS, c.nature) },
  { cle: "actif", titre: "Actif", cellule: (c) => oui(c.actif) },
];
const CHAMPS_TIERS = [
  { nom: "code", etiquette: "Code", genre: "texte", obligatoire: true, maximum: 20, suivant: true },
  { nom: "nom", etiquette: "Nom", genre: "texte", obligatoire: true, maximum: 255 },
  { nom: "nature", etiquette: "Nature", genre: "choix", obligatoire: true, conserve: true, choix: NATURES_TIERS },
] as ChampSaisie[];

function LesTiers() {
  return (
    <>
      <Creation libelle="Nouveau tiers" chemin="/tiers/" champs={CHAMPS_TIERS} />
      <Grille
        legende="Tiers"
        chemin="/tiers/"
        colonnes={COLONNES_TIERS}
        identifiant={(c) => c.code}
        chercher="Code ou libellé"
        vide="Aucun élément : créez le premier."
        recherche={useListe()}
        onRecherche={useChangerRecherche()}
      />
    </>
  );
}

interface Operation {
  id: string;
  date: string;
  libelle: string;
  montant: string;
}
const COLONNES_OPERATIONS: ColonneGrille<Operation>[] = [
  { cle: "date", titre: "Date", cellule: (o) => o.date },
  { cle: "libelle", titre: "Libellé", cellule: (o) => o.libelle },
  { cle: "montant", titre: "Montant", montant: true, tri: "decroissant", cellule: (o) => <Montant valeur={o.montant} decimales={0} devise="DJF" /> },
];

/** La liste d'un projet parmi plusieurs : en changer change le chemin de l'API. */
function Operations() {
  const [projet, definirProjet] = useState("p1");
  const changer = useChangerRecherche();
  return (
    <>
      <button type="button" onClick={() => {
          definirProjet("p2");
          changer(() => ({}));
        }}>
        {"Projet P2"}
      </button>
      <Grille
        legende="Opérations"
        chemin={`/projets/${projet}/operations/`}
        colonnes={COLONNES_OPERATIONS}
        identifiant={(o) => o.id}
        chercher="Code ou libellé"
        vide="Aucun élément : créez le premier."
        recherche={useListe()}
        onRecherche={changer}
      />
    </>
  );
}

/** La même grille, avec les colonnes au choix et le regroupement (nature, classe). */
function ComptesGroupes() {
  return (
    <Grille
      legende="Comptes"
      chemin="/comptes/"
      colonnes={COLONNES_COMPTES}
      identifiant={(c) => c.code}
      chercher="Code ou libellé"
      colonnesAuChoix
      groupes={[
        { cle: "nature", titre: "Nature", valeur: (c) => libelle(NATURES, c.nature) },
        { cle: "classe", titre: "Classe", valeur: (c) => `Classe ${c.classe}` },
      ]}
      vide="Aucun élément : créez le premier."
      recherche={useListe()}
      onRecherche={useChangerRecherche()}
    />
  );
}

const racine = createRootRouteWithContext()({ component: Outlet });
const temoin = (path: string, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => racine, path, component, validateSearch: validerRecherche });
export async function monterTemoin(chemin: string, reponses: Partial<Pick<FauxServeur, "listes" | "creations">> = {}) {
  const serveur = demarrerServeur([unCompte("amina")]);
  serveur.ouvrirSession("amina@exemple.test");
  Object.assign(serveur, reponses);
  await appliquerLangue("fr");
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  brancherFraicheur(queryClient);
  const routeur = createRouter({
    routeTree: racine.addChildren([
      temoin("/comptes", Comptes),
      temoin("/comptes-groupes", ComptesGroupes),
      temoin("/tiers", LesTiers),
      temoin("/operations", Operations),
    ]),
    history: createMemoryHistory({ initialEntries: [chemin] }),
  });
  const rendu = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={routeur as never} />
    </QueryClientProvider>,
  );
  return { serveur, routeur, queryClient, rendu };
}
