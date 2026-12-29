import { useTranslation } from "react-i18next";

import "../liste/liste.css";
import { Message } from "../ui/Message";
import "./tableur.css";

export interface RefusLigne {
  /** Le rang dans le fichier, en-tête compris (ligne 1). */
  ligne: number;
  /** La colonne fautive, telle que le serveur la nomme ; `null` pour le fichier entier. */
  champ: string | null;
  message: string;
}

export interface Rapport {
  lignes: number;
  acceptees: number;
  refus: RefusLigne[];
}

/** Le contrôle : accepté, ou la liste des refus avec leur ligne, leur colonne et leur motif. */
export function RapportImport({
  rapport,
  etiquette,
}: {
  rapport: Rapport;
  /** Le nom lisible d'une colonne : une clé du serveur n'est jamais montrée telle quelle. */
  etiquette: (colonne: string | null) => string;
}) {
  const { t } = useTranslation();
  if (rapport.refus.length === 0) {
    return <Message variante="info">{t("import.controle_ok", { lignes: rapport.lignes })}</Message>;
  }
  return (
    <div className="import__rapport">
      <Message variante="attention">{t("import.refus", { nombre: rapport.refus.length })}</Message>
      <div className="table-defilante">
        <table className="table stacked">
          <caption className="visually-hidden">{t("import.refus_titre")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("import.ligne")}</th>
              <th scope="col">{t("import.champ")}</th>
              <th scope="col">{t("import.motif")}</th>
            </tr>
          </thead>
          <tbody>
            {rapport.refus.map((refus, rang) => (
              <tr key={`${refus.ligne}-${rang}`}>
                <td data-label={t("import.ligne")} className="num">
                  {refus.ligne}
                </td>
                <td data-label={t("import.champ")}>{etiquette(refus.champ)}</td>
                <td data-label={t("import.motif")}>{refus.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
