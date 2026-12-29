import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearch } from "@tanstack/react-router";

import { moiQuery } from "../../shared/session/moi";
import { retourSur } from "../../shared/session/retour";

/** L'étape est faite : relire `/api/moi`, puis aller à la page demandée. S'il reste une étape, les gardes y mènent. */
export function useSuite(): () => Promise<void> {
  const requetes = useQueryClient();
  const routeur = useRouter();
  const { retour } = useSearch({ strict: false });
  return async () => {
    await requetes.fetchQuery({ ...moiQuery, staleTime: 0 });
    routeur.history.push(retourSur(retour));
  };
}
