import type { QueryClient } from "@tanstack/react-query";

import { surModification } from "../shared/api/client";

/**
 * Une écriture au serveur périme TOUT ce qui est en cache, y compris les autres écrans : un paiement
 * change le reste d'une activité et le tableau de bord. L'écran suivant relit. Seules les listes
 * affichées sont relues tout de suite.
 */
export function brancherFraicheur(requetes: QueryClient): void {
  surModification(() => {
    void requetes.invalidateQueries({ predicate: (r) => r.queryKey[0] !== "liste", refetchType: "none" });
    void requetes.invalidateQueries({ queryKey: ["liste"] });
  });
}
