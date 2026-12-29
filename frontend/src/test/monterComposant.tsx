import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";

import { appliquerLangue } from "../i18n";
import type { FauxServeur } from "./serveur";
import { demarrerServeur, unCompte } from "./serveur";

export type Reponses = Partial<Pick<FauxServeur, "listes" | "creations" | "modifications" | "suppressions">>;

/**
 * Un composant seul, devant un faux serveur, avec ce que l'application lui fournit toujours : les
 * requêtes et un routeur (`/` porte le composant, `/ailleurs` sert à tenter de le quitter).
 */
export async function monterComposant(noeud: ReactNode, reponses: Reponses = {}) {
  const serveur = demarrerServeur([unCompte("amina")]);
  serveur.ouvrirSession("amina@exemple.test");
  Object.assign(serveur, reponses);
  await appliquerLangue("fr");
  const racine = createRootRoute({ component: Outlet });
  const routeur = createRouter({
    routeTree: racine.addChildren([
      createRoute({ getParentRoute: () => racine, path: "/", component: () => <>{noeud}</> }),
      createRoute({ getParentRoute: () => racine, path: "/ailleurs", component: () => <p>{"/ailleurs"}</p> }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendu = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={routeur as never} />
    </QueryClientProvider>,
  );
  return { serveur, routeur, queryClient, rendu };
}
