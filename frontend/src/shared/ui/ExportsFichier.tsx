/** « Télécharger en Excel / PDF » : le serveur écrit le fichier, avec les chiffres de l'écran. */
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../api/erreurs";
import { telechargerFichier } from "../api/telecharger";
import { Bouton } from "./Bouton";
import { Message } from "./Message";

export type Sortie = "xlsx" | "pdf";

/** L'adresse d'un état, suivie du format demandé. */
export const avecSortie = (chemin: string) => (sortie: Sortie) => `${chemin}${chemin.includes("?") ? "&" : "?"}sortie=${sortie}`;

export function ExportsFichier({ adresse, nom }: { adresse: (sortie: Sortie) => string; nom: string }) {
  const { t } = useTranslation();
  const [refus, definirRefus] = useState<string | null>(null);
  async function telecharger(sortie: Sortie) {
    definirRefus(null);
    try {
      await telechargerFichier(adresse(sortie));
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    }
  }
  return (
    <>
      <div className="formulaire__actions">
        {(["xlsx", "pdf"] as const).map((sortie) => {
          const action = t(sortie === "xlsx" ? "edition.telecharger_excel" : "edition.telecharger_pdf");
          return (
            <Bouton key={sortie} variante="discret" aria-label={t("exports_fichier.nommee", { action, nom })} onClick={() => void telecharger(sortie)}>
              {action}
            </Bouton>
          );
        })}
      </div>
      {refus && <Message variante="danger">{refus}</Message>}
    </>
  );
}
