import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import type { Projet } from "./donnees";
import { optionReference } from "./SaisieProjet";

/**
 * Confier le projet à un autre ministère (plan, lot 5) : le serveur demande une confirmation et nomme
 * les deux ministères ; confirmé, tout ce qui dépend du projet le suit.
 */
export function ChangerMinistere({
  projet,
  onEnregistre,
  onRefus,
  onFermer,
}: {
  projet: Projet;
  onEnregistre: () => void;
  onRefus: (message: string) => void;
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const [demande, definirDemande] = useState<{ corps: Record<string, unknown>; question: string } | null>(null);
  const enCours = useRef(false);
  const chemin = `/projets/${projet.id}`;

  async function confirmer(corps: Record<string, unknown>) {
    if (enCours.current) return;
    enCours.current = true;
    try {
      await appeler(chemin, { methode: "PATCH", corps: { ...corps, confirmer: true } });
      onEnregistre();
    } catch (erreur) {
      onRefus(messageErreur(erreur, t));
    } finally {
      enCours.current = false;
    }
  }

  if (demande) {
    return (
      <Confirmation
        titre={t("projet.ministere_question")}
        message={`${demande.question} ${t("projet.ministere_effet")}`}
        confirmer={t("projet.ministere_confirmer")}
        renoncer={t("don.renoncer")}
        onConfirmer={() => void confirmer(demande.corps)}
        onRenoncer={onFermer}
      />
    );
  }
  return (
    <Formulaire
      titre={t("projet.ministere_titre")}
      intro={t("projet.ministere_intro", { entite: projet.entite_nom })}
      chemin={chemin}
      methode="PATCH"
      champs={[
        {
          nom: "entite_id",
          etiquette: t("projet.ministere_nouveau"),
          genre: "combo",
          obligatoire: true,
          parcourir: true,
          source: { chemin: "/entites?actif=1", option: optionReference },
        },
      ]}
      onRefus={(erreur, corps) => {
        if (erreur.code !== "CONFIRMATION_REQUISE") return false;
        definirDemande({ corps, question: messageErreur(erreur, t) });
        return true;
      }}
      // Le même ministère : rien n'a changé, rien n'est à confirmer.
      onEnregistre={onFermer}
      onFermer={onFermer}
    />
  );
}
