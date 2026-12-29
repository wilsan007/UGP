import { useState } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { telechargerFichier } from "../../shared/api/telecharger";
import { Bouton } from "../../shared/ui/Bouton";

/** Un document déposé, à télécharger d'un clic. Le refus du serveur se lit à la même place. */
export function Preuve({ id, nom }: { id: string; nom: string }) {
  const { t } = useTranslation();
  const [refus, definirRefus] = useState<string | null>(null);
  async function telecharger() {
    definirRefus(null);
    try {
      await telechargerFichier(`/documents/${id}`, nom);
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    }
  }
  return (
    <>
      <Bouton variante="discret" className="suivi__preuve" aria-label={t("document.telecharger_nom", { nom })} onClick={() => void telecharger()}>
        {nom}
      </Bouton>
      {refus && <span role="alert">{refus}</span>}
    </>
  );
}
