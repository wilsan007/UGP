import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../i18n";
import "../styles/index.css";
import { brancherFraicheur } from "./fraicheur";
import { creerRouteur } from "./routes";
import { brancherSessionPerdue } from "./sessionPerdue";

const requetes = new QueryClient({
  defaultOptions: {
    // « always » : sans réseau, une demande échoue tout de suite et le dit, au lieu d'attendre sans fin.
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000, networkMode: "always" },
    mutations: { networkMode: "always" },
  },
});
const routeur = creerRouteur({ queryClient: requetes });
brancherSessionPerdue(requetes, routeur);
brancherFraicheur(requetes);

createRoot(document.getElementById("racine") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={requetes}>
      <RouterProvider router={routeur} />
    </QueryClientProvider>
  </StrictMode>,
);
