import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import type { ChangerRecherche } from "./Grille";
import type { RechercheListe } from "./recherche";

/** Écrit les changements d'une liste dans l'adresse de la page courante. */
export function useChangerRecherche(): ChangerRecherche {
  const naviguer = useNavigate();
  return useCallback(
    (changer) =>
      // Toutes les routes de liste partagent la forme `RechercheListe`.
      void naviguer({
        to: ".",
        search: ((ancienne: RechercheListe) => changer(ancienne)) as never,
        replace: true,
      }),
    [naviguer],
  );
}
