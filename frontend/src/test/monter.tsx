import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render } from "@testing-library/react";

import { brancherFraicheur } from "../app/fraicheur";
import { creerRouteur } from "../app/routes";
import { brancherSessionPerdue } from "../app/sessionPerdue";
import { appliquerLangue } from "../i18n";
import { constater, surEtapeRequise, surNonAuthentifie } from "../shared/api/client";
import type { Compte, FauxServeur } from "./serveur";
import { demarrerServeur, unCompte } from "./serveur";
import { VIDE } from "./tableau";

export interface Monte {
  serveur: FauxServeur;
  routeur: ReturnType<typeof creerRouteur>;
  queryClient: QueryClient;
  comptes: Compte[];
}

/** L'application complète (routes, gardes, session perdue) devant un faux serveur. */
export async function monter(
  chemin: string,
  options: {
    comptes?: Compte[];
    connecteComme?: string;
    /** Le serveur est injoignable dès le premier appel. */
    panneReseau?: boolean;
    listes?: FauxServeur["listes"] | undefined;
    creations?: FauxServeur["creations"] | undefined;
    modifications?: FauxServeur["modifications"] | undefined;
    suppressions?: FauxServeur["suppressions"] | undefined;
  } = {},
): Promise<Monte & { rendu: ReturnType<typeof render> }> {
  const comptes = options.comptes ?? [unCompte("amina")];
  const serveur = demarrerServeur(comptes);
  if (options.connecteComme) serveur.ouvrirSession(`${options.connecteComme}@exemple.test`);
  // Ces écrans s'ouvrent dans bien des parcours qui ne parlent pas d'eux : ils y sont vides, pas en erreur.
  const vide = () => ({ corps: { lignes: [], total: 0 } });
  serveur.listes = { "/dons": vide, "/dossiers": vide, "/projets": vide, "/ptba": vide, "/taches": vide, "/taches/bilan": () => ({ corps: { total: 0, faites: 0, a_corriger: 0, en_retard: 0 } }), "/taches/plan": () => ({ corps: { annees: [], hors_plan: [], a_reprendre: 0 } }), "/indicateurs": vide, "/decaissements": vide, "/devises": () => ({ corps: { lignes: [] } }), "/tableau-de-bord": () => ({ corps: VIDE }), "/notifications": () => ({ corps: { lignes: [], non_lues: 0 } }), ...options.listes };
  if (options.creations) serveur.creations = options.creations;
  if (options.modifications) serveur.modifications = options.modifications;
  if (options.suppressions) serveur.suppressions = options.suppressions;
  if (options.panneReseau) serveur.panneReseau = true;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const routeur = creerRouteur({
    queryClient,
    history: createMemoryHistory({ initialEntries: [chemin] }),
  });
  brancherSessionPerdue(queryClient, routeur);
  brancherFraicheur(queryClient);
  await appliquerLangue("fr");
  const rendu = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={routeur} />
    </QueryClientProvider>,
  );
  return { serveur, routeur, queryClient, comptes, rendu };
}

export function nettoyer() {
  surNonAuthentifie(null);
  surEtapeRequise(null);
  constater(true);
  vi.unstubAllGlobals();
  document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  window.localStorage.clear();
  window.sessionStorage.clear();
}
