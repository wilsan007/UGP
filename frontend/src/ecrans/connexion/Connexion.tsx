import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearch } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appliquerLangue } from "../../i18n";
import { ErreurApi } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import "../../shared/formulaire/formulaire.css";
import { seConnecter } from "../../shared/session/api";
import { moiQuery, oublierDonnees } from "../../shared/session/moi";
import { retourSur } from "../../shared/session/retour";
import { Bouton } from "../../shared/ui/Bouton";
import { Champ } from "../../shared/ui/Champ";
import { ChampMotDePasse } from "../../shared/ui/ChampMotDePasse";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";

type Erreurs = { courriel?: string; motDePasse?: string; code?: string };

/** La connexion, en un temps ou deux : le code n'est demandé que si le serveur le réclame. */
export function Connexion() {
  const { t } = useTranslation();
  const requetes = useQueryClient();
  const routeur = useRouter();
  const { retour, expiree } = useSearch({ from: "/connexion" });
  const [courriel, definirCourriel] = useState("");
  const [motDePasse, definirMotDePasse] = useState("");
  const [code, definirCode] = useState("");
  const [demandeCode, definirDemandeCode] = useState(false);
  const [envoi, definirEnvoi] = useState(false);
  const [erreurs, definirErreurs] = useState<Erreurs>({});
  const [echec, definirEchec] = useState<string | null>(null);
  const refCourriel = useRef<HTMLInputElement>(null);
  const refMotDePasse = useRef<HTMLInputElement>(null);
  const refCode = useRef<HTMLInputElement>(null);

  useEffect(() => (demandeCode ? refCode : refCourriel).current?.focus(), [demandeCode]);

  function reculer() {
    definirDemandeCode(false);
    definirCode("");
    definirMotDePasse("");
    definirErreurs({});
    definirEchec(null);
  }

  async function soumettre(evenement: FormEvent) {
    evenement.preventDefault();
    if (envoi) return;
    definirEchec(null);
    const manques: Erreurs = demandeCode
      ? code.trim()
        ? {}
        : { code: t("connexion.code_requis") }
      : {
          ...(courriel.trim() ? {} : { courriel: t("connexion.courriel_requis") }),
          ...(motDePasse ? {} : { motDePasse: t("connexion.mot_de_passe_requis") }),
        };
    definirErreurs(manques);
    if (manques.courriel) return refCourriel.current?.focus();
    if (manques.motDePasse) return refMotDePasse.current?.focus();
    if (manques.code) return refCode.current?.focus();

    definirEnvoi(true);
    try {
      await seConnecter(courriel.trim(), motDePasse, demandeCode ? code.replace(/\s/g, "") : undefined);
      oublierDonnees(requetes);
      const moi = await requetes.fetchQuery({ ...moiQuery, staleTime: 0 });
      if (moi) await appliquerLangue(moi.langue);
      routeur.history.push(retourSur(retour)); // un chemin de ce site, avec ses paramètres
    } catch (erreur) {
      if (erreur instanceof ErreurApi && erreur.code === "CODE_REQUIS") {
        definirDemandeCode(true);
        return;
      }
      if (demandeCode) {
        const refuse = erreur instanceof ErreurApi && erreur.code === "IDENTIFIANTS_INVALIDES";
        definirEchec(refuse ? t("connexion.code_refuse") : messageErreur(erreur, t));
        definirCode("");
        refCode.current?.focus();
      } else {
        definirEchec(messageErreur(erreur, t));
        definirMotDePasse(""); // on ne garde jamais un mot de passe refusé à l'écran
        refMotDePasse.current?.focus();
      }
    } finally {
      definirEnvoi(false);
    }
  }

  return (
    <div className="etroite">
      <PageEntete
        titre={demandeCode ? t("connexion.code_titre") : t("connexion.titre")}
        intro={demandeCode ? t("connexion.code_intro") : t("connexion.intro")}
      />
      {expiree && !demandeCode && <Message variante="info">{t("connexion.session_expiree")}</Message>}
      {echec && <Message variante="danger">{echec}</Message>}
      <form className="formulaire" onSubmit={(e) => void soumettre(e)} noValidate>
        {demandeCode ? (
          <Champ
            key="code"
            ref={refCode}
            etiquette={t("connexion.code")}
            aide={t("connexion.code_aide")}
            value={code}
            onChange={(e) => definirCode(e.target.value)}
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            {...(erreurs.code ? { erreur: erreurs.code } : {})}
          />
        ) : (
          <>
            <Champ
              ref={refCourriel}
              etiquette={t("connexion.courriel")}
              type="email"
              value={courriel}
              onChange={(e) => definirCourriel(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              {...(erreurs.courriel ? { erreur: erreurs.courriel } : {})}
            />
            <ChampMotDePasse
              ref={refMotDePasse}
              etiquette={t("connexion.mot_de_passe")}
              value={motDePasse}
              onChange={(e) => definirMotDePasse(e.target.value)}
              autoComplete="current-password"
              {...(erreurs.motDePasse ? { erreur: erreurs.motDePasse } : {})}
            />
          </>
        )}
        <div className="formulaire__actions">
          <Bouton type="submit" chargement={envoi}>
            {demandeCode ? t("commun.valider") : t("connexion.valider")}
          </Bouton>
          {demandeCode && (
            <Bouton variante="discret" onClick={reculer}>
              {t("connexion.autre_compte")}
            </Bouton>
          )}
        </div>
      </form>
      {!demandeCode && <p className="muted">{t("connexion.oubli")}</p>}
    </div>
  );
}
