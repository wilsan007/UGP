import type { QueryClient } from "@tanstack/react-query";

import { surEtapeRequise, surNonAuthentifie } from "../shared/api/client";
import { oublierDonnees } from "../shared/session/moi";
import type { creerRouteur } from "./routes";

/**
 * Session perdue en cours d'usage (30 minutes sans rien faire, compte réinitialisé) : on oublie tout
 * ce qui a été lu, on revient à la connexion avec un avis, puis à la page où l'on était.
 */
export function brancherSessionPerdue(requetes: QueryClient, routeur: ReturnType<typeof creerRouteur>): void {
  surNonAuthentifie(() => {
    requetes.setQueryData(["moi"], null);
    oublierDonnees(requetes);
    const { pathname, href } = routeur.state.location;
    if (pathname === "/connexion") return;
    void routeur.navigate({ to: "/connexion", search: { retour: href, expiree: true } });
  });
  // Un rôle changé peut exiger le code à usage unique : relire « moi », et les gardes mènent à l'étape.
  surEtapeRequise(() => {
    void requetes.resetQueries({ queryKey: ["moi"] }).then(() => routeur.invalidate());
  });
}
