import type { FormEvent } from "react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ErreurApi } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import "../../shared/formulaire/formulaire.css";
import { changerMotDePasse } from "../../shared/session/api";
import { Bouton } from "../../shared/ui/Bouton";
import { ChampMotDePasse } from "../../shared/ui/ChampMotDePasse";
import { Message } from "../../shared/ui/Message";

/** La même longueur que le serveur, qui revérifie et refuse en plus les mots de passe trop courants. */
const LONGUEUR_MINIMALE = 12;
const CHAMPS = ["actuel", "nouveau", "confirmation"] as const;
type Nom = (typeof CHAMPS)[number];
const VIDE: Record<Nom, string> = { actuel: "", nouveau: "", confirmation: "" };

/** Choisir son mot de passe : à la première connexion, ou quand on veut. */
export function FormulaireMotDePasse({ onChange }: { onChange: () => void | Promise<void> }) {
  const { t } = useTranslation();
  const [valeurs, definirValeurs] = useState(VIDE);
  const [erreurs, definirErreurs] = useState<Partial<Record<Nom, string>>>({});
  const [echec, definirEchec] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const formulaire = useRef<HTMLFormElement>(null);

  function signaler(trouvees: Partial<Record<Nom, string>>) {
    definirErreurs(trouvees);
    const premier = CHAMPS.find((nom) => trouvees[nom]);
    if (premier) formulaire.current?.querySelector<HTMLInputElement>(`[name="${premier}"]`)?.focus();
    return premier !== undefined;
  }

  async function envoyer(evenement: FormEvent) {
    evenement.preventDefault();
    if (envoi) return;
    definirEchec(null);
    const { actuel, nouveau, confirmation } = valeurs;
    const locales: Partial<Record<Nom, string>> = {};
    if (!actuel) locales.actuel = t("mot_de_passe.actuel_requis");
    if (nouveau.length < LONGUEUR_MINIMALE) locales.nouveau = t("mot_de_passe.trop_court", { nombre: LONGUEUR_MINIMALE });
    else if (nouveau === actuel) locales.nouveau = t("mot_de_passe.identique");
    else if (confirmation !== nouveau) locales.confirmation = t("mot_de_passe.different");
    if (signaler(locales)) return;

    definirEnvoi(true);
    try {
      await changerMotDePasse(actuel, nouveau);
      definirValeurs(VIDE);
      await onChange();
    } catch (erreur) {
      const champ = erreur instanceof ErreurApi ? erreur.champ : undefined;
      if (champ === "actuel") signaler({ actuel: t("mot_de_passe.actuel_refuse") });
      else if (champ === "nouveau") signaler({ nouveau: t("mot_de_passe.nouveau_refuse") });
      else definirEchec(messageErreur(erreur, t));
    } finally {
      definirEnvoi(false);
    }
  }

  const champ = (nom: Nom, complete: string, aide?: string) => (
    <ChampMotDePasse
      name={nom}
      etiquette={t(`mot_de_passe.${nom}`)}
      autoComplete={complete}
      value={valeurs[nom]}
      onChange={(e) => definirValeurs({ ...valeurs, [nom]: e.target.value })}
      {...(aide ? { aide } : {})}
      {...(erreurs[nom] ? { erreur: erreurs[nom] } : {})}
    />
  );
  return (
    <form ref={formulaire} className="formulaire" onSubmit={(e) => void envoyer(e)} noValidate>
      {echec && <Message variante="danger">{echec}</Message>}
      {champ("actuel", "current-password")}
      {champ("nouveau", "new-password", t("mot_de_passe.regle", { nombre: LONGUEUR_MINIMALE }))}
      {champ("confirmation", "new-password")}
      <div className="formulaire__actions">
        <Bouton type="submit" chargement={envoi}>
          {t("mot_de_passe.enregistrer")}
        </Bouton>
      </div>
    </form>
  );
}
