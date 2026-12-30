import type { QueryClient } from "@tanstack/react-query";
import type { RouterHistory } from "@tanstack/react-router";
import { createRootRouteWithContext, createRoute, createRouter, notFound, redirect } from "@tanstack/react-router";

import { Administration } from "../ecrans/administration/Administration";
import { Besoins } from "../ecrans/besoins/Besoins";
import { EcranTaux } from "../ecrans/besoins/EcranTaux";
import { FicheDomaine } from "../ecrans/besoins/FicheDomaine";
import { MonCompte } from "../ecrans/compte/MonCompte";
import { Notifications } from "../ecrans/notifications/Notifications";
import { RapportDeSynthese } from "../ecrans/tableau/Rapport";
import { TableauDeBord } from "../ecrans/tableau/TableauDeBord";
import { Connexion } from "../ecrans/connexion/Connexion";
import { Bordereau } from "../ecrans/decaissements/Bordereau";
import { Decaissements } from "../ecrans/decaissements/Decaissements";
import { FicheDecaissement } from "../ecrans/decaissements/FicheDecaissement";
import { NouvelleDemande } from "../ecrans/decaissements/NouvelleDemande";
import { Donateurs } from "../ecrans/dons/Donateurs";
import { Dossiers } from "../ecrans/dossiers/Dossiers";
import { FicheDossier } from "../ecrans/dossiers/FicheDossier";
import { Dons } from "../ecrans/dons/Dons";
import { FicheDon } from "../ecrans/dons/FicheDon";
import { MiseAJourTrimestrielle } from "../ecrans/projets/MiseAJourTrimestrielle";
import { FicheProjet } from "../ecrans/projets/FicheProjet";
import { FicheTache } from "../ecrans/suivi/FicheTache";
import { Projets } from "../ecrans/projets/Projets";
import type { RecherchePtba } from "../ecrans/ptba/donnees";
import { EcranPtba } from "../ecrans/ptba/EcranPtba";
import { DoubleFacteur } from "../ecrans/premiers-pas/DoubleFacteur";
import { MotDePasseInitial } from "../ecrans/premiers-pas/MotDePasseInitial";
import { IDENTIFIANT_TECHNIQUE as UUID } from "../shared/formulaire/Combo";
import { validerRecherche } from "../shared/liste/recherche";
import type { RechercheListe } from "../shared/liste/recherche";
import { moiQuery } from "../shared/session/moi";
import { retourSur } from "../shared/session/retour";
import type { Etape, Moi } from "../shared/session/types";
import { ECRANS } from "./ecrans";
import type { Ecran } from "./ecrans";
import { MiseEnPage } from "./MiseEnPage";
import { PageEnAttente, PageErreur, PageIntrouvable } from "./PagesSpeciales";

export interface ContexteRouteur {
  queryClient: QueryClient;
}

/** La page demandée avant la connexion ou l'étape du compte. Vérifiée par `retourSur` avant tout usage. */
interface RechercheRetour {
  retour?: string;
}
const validerRetour = (brut: Record<string, unknown>): RechercheRetour =>
  typeof brut.retour === "string" ? { retour: brut.retour } : {};

const racine = createRootRouteWithContext<ContexteRouteur>()({ component: MiseEnPage });

const connexion = createRoute({
  getParentRoute: () => racine,
  path: "/connexion",
  validateSearch: (brut: Record<string, unknown>): RechercheRetour & { expiree?: true } => ({
    ...validerRetour(brut),
    ...(brut.expiree === true ? { expiree: true as const } : {}),
  }),
  // Déjà connecté : la page de connexion n'a rien à offrir.
  beforeLoad: async ({ context, search }) => {
    if (await context.queryClient.ensureQueryData(moiQuery)) throw redirect({ href: retourSur(search.retour) });
  },
  component: Connexion,
});

const PAGE_DE_L_ETAPE = {
  MOT_DE_PASSE_A_CHANGER: "/premiers-pas/mot-de-passe",
  DOUBLE_FACTEUR_REQUIS: "/premiers-pas/double-facteur",
} as const satisfies Record<Etape, string>;

/** Une étape ne s'ouvre qu'à qui doit la faire ; l'étape finie, on va à la page demandée. */
const gardeEtape =
  (etape: Etape) =>
  async ({ context, search }: { context: ContexteRouteur; search: RechercheRetour }) => {
    const moi = await context.queryClient.ensureQueryData(moiQuery);
    if (moi?.etape !== etape) throw redirect({ href: retourSur(search.retour) });
  };
const motDePasse = createRoute({
  getParentRoute: () => racine,
  path: PAGE_DE_L_ETAPE.MOT_DE_PASSE_A_CHANGER,
  validateSearch: validerRetour,
  beforeLoad: gardeEtape("MOT_DE_PASSE_A_CHANGER"),
  component: MotDePasseInitial,
});
const doubleFacteur = createRoute({
  getParentRoute: () => racine,
  path: PAGE_DE_L_ETAPE.DOUBLE_FACTEUR_REQUIS,
  validateSearch: validerRetour,
  beforeLoad: gardeEtape("DOUBLE_FACTEUR_REQUIS"),
  component: DoubleFacteur,
});

/** Tout ce qui est derrière la connexion : sans session, ou étape en attente, on y va d'abord — puis ici. */
const protege = createRoute({
  getParentRoute: () => racine,
  id: "protege",
  beforeLoad: async ({ context, location }) => {
    const moi = await context.queryClient.ensureQueryData(moiQuery);
    const search = { retour: location.href };
    if (!moi) throw redirect({ to: "/connexion", search });
    if (moi.etape) throw redirect({ to: PAGE_DE_L_ETAPE[moi.etape], search });
    return { moi };
  },
});
const accueil = createRoute({
  getParentRoute: () => protege,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/tableau-de-bord", replace: true });
  },
});
const monCompte = createRoute({ getParentRoute: () => protege, path: "/mon-compte", component: MonCompte });

/** La garde d'un écran : un rôle qui ne l'ouvre pas répond comme pour une page qui n'existe pas. */
const garde =
  (chemin: Ecran["chemin"]) =>
  ({ context }: { context: { moi: Moi } }) => {
    if (!ECRANS.find((x) => x.chemin === chemin)?.visible(context.moi)) throw notFound();
  };
// `vue` : l'onglet ouvert ; le reste est la recherche de sa liste.
const validerVue = (brut: Record<string, unknown>): RechercheListe & { vue?: string | undefined } => ({
  ...validerRecherche(brut),
  vue: typeof brut.vue === "string" ? brut.vue : undefined,
});
// `depuis` : l'année de départ des montants, ou « tout ».
const validerTableau = (brut: Record<string, unknown>): RechercheListe & { vue?: string | undefined; depuis?: number | "tout" | undefined } => ({
  ...validerVue(brut),
  depuis: brut.depuis === "tout" ? "tout" : Number.isInteger(Number(brut.depuis)) && brut.depuis ? Number(brut.depuis) : undefined,
});
const besoins = createRoute({ getParentRoute: () => protege, path: "/besoins", beforeLoad: garde("/besoins"), component: Besoins });
const tauxDeChange = createRoute({ getParentRoute: () => protege, path: "/besoins/taux", validateSearch: validerRecherche, beforeLoad: garde("/besoins"), component: EcranTaux });
const ficheDomaine = createRoute({ getParentRoute: () => protege, path: "/besoins/$id", beforeLoad: garde("/besoins"), component: FicheDomaine });
const administration = createRoute({ getParentRoute: () => protege, path: "/administration", validateSearch: validerVue, beforeLoad: garde("/administration"), component: Administration });
const notifications = createRoute({ getParentRoute: () => protege, path: "/notifications", component: Notifications });
const tableau = createRoute({ getParentRoute: () => protege, path: "/tableau-de-bord", validateSearch: validerTableau, component: TableauDeBord });
const synthese = createRoute({ getParentRoute: () => protege, path: "/tableau-de-bord/rapport", component: RapportDeSynthese });
const dons = createRoute({ getParentRoute: () => protege, path: "/dons", validateSearch: validerRecherche, component: Dons });
const dossiers = createRoute({ getParentRoute: () => protege, path: "/dons/dossiers", validateSearch: validerRecherche, component: Dossiers });
const ficheDossier = createRoute({ getParentRoute: () => protege, path: "/dons/dossiers/$id", validateSearch: validerVue, component: FicheDossier });
const donateurs = createRoute({ getParentRoute: () => protege, path: "/dons/donateurs", validateSearch: validerRecherche, component: Donateurs });
const ficheDon = createRoute({ getParentRoute: () => protege, path: "/dons/$id", validateSearch: validerVue, component: FicheDon });
const projets = createRoute({ getParentRoute: () => protege, path: "/projets", validateSearch: validerVue, component: Projets });
const ficheProjet = createRoute({ getParentRoute: () => protege, path: "/projets/$id", validateSearch: validerVue, component: FicheProjet });
const ficheTache = createRoute({ getParentRoute: () => protege, path: "/projets/suivi/$id", component: FicheTache });
const decaissements = createRoute({ getParentRoute: () => protege, path: "/decaissements", validateSearch: validerVue, component: Decaissements });
const nouvelleDemande = createRoute({ getParentRoute: () => protege, path: "/decaissements/nouveau", component: NouvelleDemande });
const ficheDecaissement = createRoute({ getParentRoute: () => protege, path: "/decaissements/$id", validateSearch: validerRecherche, component: FicheDecaissement });
const bordereau = createRoute({ getParentRoute: () => protege, path: "/decaissements/$id/bordereau", component: Bordereau });
const entier = (brut: unknown, min: number, max: number) =>
  typeof brut === "number" && Number.isInteger(brut) && brut >= min && brut <= max ? brut : undefined;
// La recherche de liste sert aux preuves ; sans trimestre, il n'y a rien à ouvrir.
const miseAJour = createRoute({
  getParentRoute: () => protege,
  path: "/projets/$id/mise-a-jour",
  validateSearch: (brut: Record<string, unknown>): RechercheListe & { annee?: number | undefined; trimestre?: number | undefined } => ({
    ...validerRecherche(brut),
    annee: entier(brut.annee, 2000, 2100),
    trimestre: entier(brut.trimestre, 1, 4),
  }),
  beforeLoad: ({ search }) => {
    if (!search.annee || !search.trimestre) throw notFound();
  },
  component: MiseAJourTrimestrielle,
});
// Sans projet : la liste des plans et sa recherche. Avec un projet : son plan, une année, une version.
const ptba = createRoute({
  getParentRoute: () => protege,
  path: "/ptba",
  validateSearch: (brut: Record<string, unknown>): RecherchePtba => ({
    ...validerRecherche(brut),
    projet: typeof brut.projet === "string" && UUID.test(brut.projet) ? brut.projet : undefined,
    annee: entier(brut.annee, 2000, 2100),
    version: entier(brut.version, 1, 32767),
    vue: brut.vue === "gantt" ? "gantt" : brut.vue === "tableau" ? "tableau" : undefined,
  }),
  component: EcranPtba,
});

const arbre = racine.addChildren([
  connexion,
  motDePasse,
  doubleFacteur,
  protege.addChildren([
    accueil,
    monCompte,
    notifications,
    tableau,
    synthese,
    dons,
    dossiers,
    ficheDossier,
    donateurs,
    ficheDon,
    projets,
    ficheProjet,
    ficheTache,
    miseAJour,
    ptba,
    decaissements,
    nouvelleDemande,
    ficheDecaissement,
    bordereau,
    besoins,
    tauxDeChange,
    ficheDomaine,
    administration,
  ]),
]);

export function creerRouteur({ queryClient, history }: { queryClient: QueryClient; history?: RouterHistory }) {
  return createRouter({
    routeTree: arbre,
    context: { queryClient },
    defaultPendingComponent: PageEnAttente,
    defaultPendingMs: 200,
    defaultErrorComponent: PageErreur,
    defaultNotFoundComponent: PageIntrouvable,
    ...(history ? { history } : {}),
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof creerRouteur>;
  }
}
