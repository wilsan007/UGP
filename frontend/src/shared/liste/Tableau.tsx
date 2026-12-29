import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { Bouton } from "../ui/Bouton";
import { Message } from "../ui/Message";
import { Squelette } from "../ui/Squelette";
import type { ColonneGrille } from "./Grille";
import type { PageListe } from "./recherche";
import "./liste.css";

/**
 * Une petite liste que le serveur rend entière (les versements d'un don) : ni pages, ni tri, ni
 * recherche. Mêmes quatre états que la grille, mêmes cartes sur un téléphone.
 */
export function Tableau<T extends { id: string }>({
  legende,
  chemin,
  colonnes,
  vide,
  actions,
}: {
  legende: string;
  chemin: string;
  colonnes: ColonneGrille<T>[];
  /** Une phrase et l'action suivante. */
  vide: string;
  actions?: ((element: T) => ReactNode) | undefined;
}) {
  const { t } = useTranslation();
  const { data, error, refetch } = useQuery({
    queryKey: ["liste", chemin],
    queryFn: ({ signal }) => appeler<T[] | PageListe<T>>(chemin, { signal }),
  });
  if (error) {
    return (
      <div className="liste">
        <Message variante="danger">{messageErreur(error, t)}</Message>
        <div>
          <Bouton variante="secondaire" onClick={() => void refetch()}>
            {t("commun.reessayer")}
          </Bouton>
        </div>
      </div>
    );
  }
  if (!data) return <Squelette lignes={2} />;
  const lignes = Array.isArray(data) ? data : data.lignes;
  if (lignes.length === 0) {
    return (
      <div className="empty">
        <p role="status">{vide}</p>
      </div>
    );
  }
  const total = Array.isArray(data) ? lignes.length : data.total;
  return (
    <div className="table-defilante">
      {/* Le serveur rend au plus 50 lignes : une liste coupée se dit. */}
      {total > lignes.length && <p className="muted">{t("liste.coupee", { montrees: lignes.length, total })}</p>}
      <table className="table stacked">
        <caption className="visually-hidden">{legende}</caption>
        <thead>
          <tr>
            {colonnes.map((c) => (
              <th key={c.cle} scope="col" className={c.montant ? "num" : undefined}>
                {c.titre}
              </th>
            ))}
            {actions && (
              <th scope="col">
                <span className="visually-hidden">{t("liste.actions")}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {lignes.map((ligne) => (
            <tr key={ligne.id} data-testid="ligne">
              {colonnes.map((c) => (
                <td key={c.cle} data-label={c.titre} className={c.montant ? "num" : undefined}>
                  {c.cellule(ligne)}
                </td>
              ))}
              {actions && <td className="liste__actions">{actions(ligne)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
