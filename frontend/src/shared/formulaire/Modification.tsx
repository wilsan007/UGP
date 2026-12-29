import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { ErreurApi, appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { Bouton } from "../ui/Bouton";
import { Champ } from "../ui/Champ";
import { Message } from "../ui/Message";
import type { ChampSaisie } from "./Formulaire";
import "./formulaire.css";

type Valeur = string | boolean;
type Valeurs = Record<string, Valeur>;

const vide = (c: ChampSaisie): Valeur => (c.genre === "booleen" ? false : "");

/** La clé du message à montrer, si la saisie du champ ne peut pas partir. */
function defaut(c: ChampSaisie, valeur: Valeur): string | null {
  if (typeof valeur === "boolean") return null;
  return !valeur.trim() && c.obligatoire ? "saisie.obligatoire" : null;
}

/** Ce qui part au serveur : les textes débarrassés de leurs blancs, rien pour un champ facultatif vide. */
function corpsDe(champs: ChampSaisie[], valeurs: Valeurs): Record<string, string | boolean> {
  const corps: Record<string, string | boolean> = {};
  for (const c of champs) {
    const v = valeurs[c.nom] ?? vide(c);
    const envoyee = typeof v === "boolean" ? v : v.trim();
    if (envoyee !== "") corps[c.nom] = envoyee;
  }
  return corps;
}

/**
 * La modification d'un élément existant : les champs arrivent préremplis, un enregistrement
 * PATCH, puis la fenêtre se ferme et la liste se relit. Contrairement à la saisie en chaîne,
 * il n'y a pas de « suivant » : on modifie un élément précis. (Les combos ne sont pas encore
 * modifiables ici : la création les couvre.)
 */
export function Modification({
  titre,
  chemin,
  liste,
  champs,
  initiales,
  onFermer,
}: {
  titre: string;
  /** Le chemin PATCH de l'élément modifié. */
  chemin: string;
  /** Le chemin de la liste à relire après le succès. */
  liste: string;
  champs: ChampSaisie[];
  initiales: Record<string, string | boolean>;
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const id = useId();
  const [valeurs, definirValeurs] = useState<Valeurs>(() =>
    Object.fromEntries(champs.map((c) => [c.nom, initiales[c.nom] ?? vide(c)])),
  );
  const [erreurs, definirErreurs] = useState<Record<string, string>>({});
  const [refus, definirRefus] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const enCours = useRef(false);
  const saisies = useRef(new Map<string, HTMLInputElement | HTMLSelectElement>());
  const premier = champs[0]?.nom ?? "";

  useEffect(() => {
    const cible = saisies.current.get(premier);
    cible?.focus();
    if (cible instanceof HTMLInputElement && cible.type === "text") cible.select();
    // Le préremplissage ne change pas en cours de route : on vise une fois, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retenir = (nom: string) => (element: HTMLInputElement | HTMLSelectElement | null) => {
    if (element) saisies.current.set(nom, element);
  };
  const poser = (nom: string, valeur: Valeur) => {
    definirValeurs((v) => ({ ...v, [nom]: valeur }));
    definirErreurs((e) => Object.fromEntries(Object.entries(e).filter(([cle]) => cle !== nom)));
  };

  async function envoyer(evenement: FormEvent) {
    evenement.preventDefault();
    if (enCours.current) return;
    definirRefus(null);
    const trouvees = Object.fromEntries(
      champs.flatMap((c) => {
        const cle = defaut(c, valeurs[c.nom] ?? vide(c));
        return cle ? [[c.nom, t(cle)]] : [];
      }),
    );
    definirErreurs(trouvees);
    if (champs.some((c) => trouvees[c.nom])) return;
    enCours.current = true;
    definirEnvoi(true);
    try {
      await appeler(chemin, { methode: "PATCH", corps: corpsDe(champs, valeurs) });
      void client.invalidateQueries({ queryKey: ["liste", liste] });
      void client.invalidateQueries({ queryKey: ["recherche", liste] });
      onFermer();
    } catch (erreur) {
      const vise = erreur instanceof ErreurApi ? champs.find((c) => c.nom === erreur.champ) : undefined;
      if (vise) {
        definirErreurs({ [vise.nom]: messageErreur(erreur, t) });
      } else {
        definirRefus(messageErreur(erreur, t));
      }
    } finally {
      enCours.current = false;
      definirEnvoi(false);
    }
  }

  function auClavier(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      onFermer();
    }
  }

  return (
    <form className="formulaire" aria-labelledby={`${id}-titre`} onSubmit={envoyer} onKeyDown={auClavier} noValidate>
      <h2 id={`${id}-titre`} className="titre-section">
        {titre}
      </h2>
      <div className="formulaire__champs">
        {champs.map((c) => {
          const valeur = valeurs[c.nom] ?? vide(c);
          const erreur = erreurs[c.nom];
          if (c.genre === "choix") {
            const idChamp = `${id}-${c.nom}`;
            return (
              <div key={c.nom} className="champ">
                <label className="champ__etiquette" htmlFor={idChamp}>
                  {c.etiquette}
                </label>
                <select
                  id={idChamp}
                  ref={retenir(c.nom)}
                  className="champ__saisie"
                  aria-required={c.obligatoire || undefined}
                  aria-invalid={erreur ? true : undefined}
                  aria-describedby={erreur ? `${idChamp}-erreur` : undefined}
                  value={valeur as string}
                  onChange={(e) => poser(c.nom, e.target.value)}
                >
                  <option value="">{t("saisie.a_choisir")}</option>
                  {c.choix?.map((o) => (
                    <option key={o.valeur} value={o.valeur}>
                      {o.libelle}
                    </option>
                  ))}
                </select>
                {erreur && (
                  <p id={`${idChamp}-erreur`} className="champ__erreur" role="alert">
                    {erreur}
                  </p>
                )}
              </div>
            );
          }
          if (c.genre === "booleen") {
            return (
              <label key={c.nom} className="formulaire__case">
                <input
                  type="checkbox"
                  ref={retenir(c.nom)}
                  checked={valeur as boolean}
                  onChange={(e) => poser(c.nom, e.target.checked)}
                />
                {c.etiquette}
                {erreur && (
                  <span className="champ__erreur" role="alert">
                    {erreur}
                  </span>
                )}
              </label>
            );
          }
          return (
            <Champ
              key={c.nom}
              ref={retenir(c.nom)}
              type="text"
              etiquette={c.etiquette}
              autoComplete="off"
              maxLength={c.maximum}
              aria-required={c.obligatoire || undefined}
              readOnly={envoi}
              value={valeur as string}
              onChange={(e) => poser(c.nom, e.target.value)}
              {...(c.aide ? { aide: c.aide } : {})}
              {...(erreur ? { erreur } : {})}
            />
          );
        })}
      </div>
      {refus && <Message variante="danger">{refus}</Message>}
      <div className="formulaire__actions">
        {/* Jamais désactivé : le navigateur ne validerait plus au clavier et le curseur sauterait. */}
        <Bouton type="submit" aria-busy={envoi || undefined}>
          {t("commun.enregistrer")}
        </Bouton>
        <Bouton variante="secondaire" onClick={onFermer}>
          {t("commun.fermer")}
        </Bouton>
      </div>
    </form>
  );
}