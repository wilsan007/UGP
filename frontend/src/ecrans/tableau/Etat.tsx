import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Squelette } from "../../shared/ui/Squelette";
import type { Tableau } from "./donnees";
import { useTableau } from "./donnees";
import "../../shared/gabarits/detail.css";

/** L'attente et l'erreur, communes au tableau de bord et au rapport. */
export function ChargerTableau({ titre, depuis, children }: {
  titre: string;
  depuis?: number | null;
  children: (tableau: Tableau) => ReactNode;
}) {
  const { t } = useTranslation();
  const { data, error, refetch } = useTableau(depuis);
  if (data) return children(data);
  return (
    <>
      <PageEntete titre={titre} />
      {error ? (
        <>
          <Message variante="danger">{messageErreur(error, t)}</Message>
          <div>
            <Bouton variante="secondaire" onClick={() => void refetch()}>
              {t("commun.reessayer")}
            </Bouton>
          </div>
        </>
      ) : (
        <Squelette />
      )}
    </>
  );
}
