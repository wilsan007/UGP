import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { Bouton } from "../ui/Bouton";
import { Message } from "../ui/Message";
import { PageEntete } from "../ui/PageEntete";
import { Squelette } from "../ui/Squelette";
import "./detail.css";

/** La page d'un élément : le retour à sa liste, puis l'attente, l'erreur ou la fiche. */
export function ChargerFiche<T>({
  chemin,
  liste,
  vue,
  retour,
  titre,
  relire = false,
  children,
}: {
  chemin: string;
  liste: "/dons" | "/dons/dossiers" | "/projets" | "/ptba" | "/decaissements";
  /** L'onglet de cette liste où revenir. */
  vue?: string;
  retour: string;
  /** Le titre tant que l'élément n'est pas là. */
  titre: string;
  /** Une page qui se remplit part toujours de ce que le serveur connaît, jamais d'une copie d'une visite passée. */
  relire?: boolean;
  children: (element: T) => ReactNode;
}) {
  const { t } = useTranslation();
  const { data, error, refetch } = useQuery({
    queryKey: ["liste", chemin],
    queryFn: ({ signal }) => appeler<T>(chemin, { signal }),
    ...(relire ? { gcTime: 0 } : {}),
  });
  return (
    <>
      <Link to={liste} {...(vue ? { search: { vue } as never } : {})} activeOptions={{ exact: true, includeSearch: true }} className="detail__retour">
        {retour}
      </Link>
      {error ? (
        <>
          <PageEntete titre={titre} />
          <Message variante="danger">{messageErreur(error, t)}</Message>
          <div>
            <Bouton variante="secondaire" onClick={() => void refetch()}>
              {t("commun.reessayer")}
            </Bouton>
          </div>
        </>
      ) : data ? (
        children(data)
      ) : (
        <>
          <PageEntete titre={titre} />
          <Squelette />
        </>
      )}
    </>
  );
}

/** Une information et son nom, dans une `<dl>`. */
export function Info({ nom, children }: { nom: string; children: ReactNode }) {
  return (
    <div>
      <dt>{nom}</dt>
      <dd>{children}</dd>
    </div>
  );
}
