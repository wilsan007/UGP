import { useQueryClient } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ErreurApi, appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { imbriquer, lireChemin } from "../formulaire/imbriquer";
import { Bouton } from "../ui/Bouton";
import { Message } from "../ui/Message";
import { ChampDeGabarit, defautChamp, valeurDe, valeurSimple } from "./champs";
import type { ChampGabarit, EtatChamp, Valeur } from "./champs";
import { Confirmation } from "./Confirmation";

export type ModeFiche = "consultation" | "ajout" | "modification" | "duplication";

/** Les valeurs d'un enregistrement, par nom de champ. Un montant y reste une chaîne. */
export type Enregistrement = Record<string, string | boolean>;

export interface ContexteChamp {
  mode: ModeFiche;
  /** Les valeurs des champs DÉCLARÉS AVANT celui qui les lit (et, pour `grise`, de tous). */
  valeurs: Readonly<Enregistrement>;
}

export interface ChampFiche extends ChampGabarit {
  /** Saisi à la création, plus jamais ensuite (le code). */
  immuable?: boolean;
  /** Jamais saisi, ou pas dans ce contexte : rien n'est envoyé. */
  grise?: boolean | ((contexte: ContexteChamp) => boolean);
  /** La valeur offerte à l'ajout, modifiable ; une fonction suit les champs tant qu'on n'a rien tapé. */
  propose?: string | boolean | ((contexte: ContexteChamp) => string | boolean);
  /** Ce qui part quand le serveur n'attend pas le texte saisi (entier, montant à la virgule). */
  versServeur?: (texte: string) => string | number | null;
}

export interface DroitsFiche {
  ajouter?: boolean;
  modifier?: boolean;
  dupliquer?: boolean;
  supprimer?: boolean;
}

export interface ProprietesFiche {
  titre: string;
  /** Le chemin de la collection : POST pour ajouter, et liste à relire après tout changement. */
  collection: string;
  /** Le champ qui désigne un élément ; l'élément est à `collection + clé + "/"`. */
  cle?: string;
  /** Le champ qui NOMME l'élément à l'écran, quand la clé est un identifiant technique. */
  nom?: string;
  champs: ChampFiche[];
  /** L'enregistrement consulté ; `null` : la fiche s'ouvre en ajout. */
  initial: Enregistrement | null;
  /** Les actions à montrer. L'interface masque, le serveur revérifie. */
  droits: DroitsFiche;
  /** Quand le serveur a sa propre duplication : son chemin et les seuls champs qu'elle reçoit. */
  duplication?: { chemin: (cle: string) => string; champs: string[] };
  /** Quand la réponse du serveur ne porte pas les champs sous leur nom (libellés multilingues). */
  depuisServeur?: (reponse: unknown) => Enregistrement;
  /** Les autres boutons de la consultation (éditions, exports). */
  actions?: ReactNode;
  onFermer: () => void;
  /** Prévient la page qu'une saisie commence ou finit : elle ne doit pas changer d'élément entre-temps. */
  onSaisie?: (enCours: boolean) => void;
}

type Cible = { champ: true } | { action: "modifier" | "ajouter" | "supprimer" } | { element: Element | null };
type Question = { genre: "supprimer" | "fermer"; retour: Element | null };

const lue = (valeur: unknown): string | boolean | undefined => {
  if (typeof valeur === "string" || typeof valeur === "boolean") return valeur;
  // Un entier (rang, durée) devient du texte ; un montant arrive déjà en chaîne.
  if (typeof valeur === "number") return String(valeur);
  return valeur === null ? "" : undefined;
};

/**
 * La fiche de l’UGP, selon le cycle commun à toutes les fenêtres : consultation (champs grisés) →
 * ajouter, modifier ou dupliquer → valider ou annuler → consultation. Supprimer demande
 * confirmation ; fermer ou quitter la page avec une saisie non enregistrée aussi.
 */
export function Fiche({
  titre,
  collection,
  cle = "code",
  nom = cle,
  champs,
  initial,
  droits,
  duplication,
  depuisServeur,
  actions,
  onFermer,
  onSaisie,
}: ProprietesFiche) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const id = useId();
  const [element, definirElement] = useState<Enregistrement | null>(initial);
  const [mode, definirMode] = useState<ModeFiche>(initial ? "consultation" : "ajout");
  /** Seulement ce que l'utilisateur a touché : le reste se déduit du mode. */
  const [saisie, definirSaisie] = useState<Record<string, Valeur>>({});
  const [erreurs, definirErreurs] = useState<Record<string, string>>({});
  const [refus, definirRefus] = useState<string | null>(null);
  const [fait, definirFait] = useState<string | null>(null);
  const [question, definirQuestion] = useState<Question | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const enCours = useRef(false); // un état n'est pas lu assez tôt pour arrêter un double « Entrée »
  const formulaire = useRef<HTMLFormElement>(null);
  const saisies = useRef(new Map<string, HTMLInputElement | HTMLSelectElement>());
  const [cible, definirCible] = useState<Cible>(() => (initial ? { action: "modifier" } : { champ: true }));

  const designation = String(element?.[cle] ?? "");
  const affiche = String(element?.[nom] ?? designation);
  const enEdition = mode !== "consultation";
  const cheminDe = (e: Enregistrement) => `${collection}${encodeURIComponent(String(e[cle] ?? ""))}/`;

  const horsDuplication = (c: ChampFiche, m: ModeFiche) => m === "duplication" && !!duplication && !duplication.champs.includes(c.nom);

  /** Les valeurs affichées : ce qui est tapé, sinon la proposition, sinon l'enregistrement. */
  function valeursPour(m: ModeFiche, touchees: Record<string, Valeur>) {
    const valeurs: Record<string, Valeur> = {};
    const simples: Enregistrement = {};
    for (const c of champs) {
      const touchee = touchees[c.nom];
      const propose = c.propose !== undefined && (m === "ajout" || horsDuplication(c, m));
      const reprise = m !== "ajout" && !(m === "duplication" && c.nom === cle);
      const valeur =
        touchee ??
        valeurDe(
          c,
          propose
            ? typeof c.propose === "function"
              ? c.propose({ mode: m, valeurs: { ...simples } })
              : c.propose
            : reprise
              ? element?.[c.nom]
              : undefined,
        );
      valeurs[c.nom] = valeur;
      simples[c.nom] = valeurSimple(valeur);
    }
    return { valeurs, simples };
  }
  const { valeurs, simples } = valeursPour(mode, saisie);
  const depart = valeursPour(mode, {}).simples;
  const sale = enEdition && champs.some((c) => simples[c.nom] !== depart[c.nom]);

  const estGrise = (c: ChampFiche, m: ModeFiche, v: Enregistrement) =>
    m === "consultation" ||
    (m === "modification" && (c.immuable === true || c.nom === cle)) ||
    horsDuplication(c, m) ||
    (typeof c.grise === "function" ? c.grise({ mode: m, valeurs: v }) : c.grise === true);

  const etatDe = (c: ChampFiche): EtatChamp => {
    if (estGrise(c, mode, simples)) return "grise";
    if (c.obligatoire) return "obligatoire";
    return c.propose !== undefined && mode === "ajout" && !(c.nom in saisie) ? "propose" : "libre";
  };

  useEffect(() => {
    if ("element" in cible) {
      (cible.element as HTMLElement | null)?.focus();
      return;
    }
    if ("champ" in cible) {
      const premier = champs.find((c) => !estGrise(c, mode, simples));
      const saisieVisee = saisies.current.get(premier?.nom ?? "");
      saisieVisee?.focus();
      if (saisieVisee instanceof HTMLInputElement && saisieVisee.type === "text") saisieVisee.select();
      return;
    }
    const zone = formulaire.current;
    (zone?.querySelector<HTMLElement>(`[data-action="${cible.action}"]`) ?? zone?.querySelector<HTMLElement>('[data-action="fermer"]'))?.focus();
    // Le curseur ne bouge que sur demande, jamais parce qu'une valeur a changé.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cible]);

  // À la fermeture, le curseur retourne d'où la fiche a été ouverte.
  const [origine] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (origine instanceof HTMLElement && origine.isConnected) origine.focus();
    },
    [origine],
  );

  const prevenir = useRef(onSaisie);
  useEffect(() => {
    prevenir.current = onSaisie;
  });
  useEffect(() => {
    prevenir.current?.(enEdition);
  }, [enEdition]);
  useEffect(() => () => prevenir.current?.(false), []);

  // Quitter la page (menu, retour, fermeture de l'onglet) avec une saisie : on demande d'abord.
  // La connexion n'est jamais retenue : une session tombée ne laisse rien à enregistrer.
  const bloqueur = useBlocker({
    shouldBlockFn: ({ current, next }) => sale && next.pathname !== current.pathname && String(next.pathname) !== "/connexion",
    enableBeforeUnload: () => sale,
    withResolver: true,
  });

  function passer(suivant: ModeFiche, vers: Cible) {
    definirMode(suivant);
    definirSaisie({});
    definirErreurs({});
    definirRefus(null);
    definirFait(null);
    definirCible({ ...vers });
  }

  function annuler() {
    if (element) passer("consultation", { action: "modifier" });
    else onFermer();
  }

  function fermer() {
    // Tant que le serveur n'a pas répondu, on ne sait pas si la saisie est enregistrée.
    if (enCours.current) return;
    if (sale) definirQuestion({ genre: "fermer", retour: document.activeElement });
    else onFermer();
  }

  function renoncer() {
    const retour = question?.retour ?? null;
    definirQuestion(null);
    definirCible({ element: retour });
  }

  const relire = () => {
    void client.invalidateQueries({ queryKey: ["liste", collection] });
    void client.invalidateQueries({ queryKey: ["recherche", collection] });
  };

  async function supprimer() {
    if (!element || enCours.current) return;
    definirQuestion(null);
    definirRefus(null);
    definirFait(null);
    enCours.current = true;
    definirEnvoi(true);
    try {
      await appeler(cheminDe(element), { methode: "DELETE" });
      definirElement(null);
      definirFait(t("fiche.supprime", { element: affiche }));
      definirCible({ action: "ajouter" });
      relire();
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
      definirCible({ action: "supprimer" });
    } finally {
      enCours.current = false;
      definirEnvoi(false);
    }
  }

  async function valider(evenement: FormEvent) {
    evenement.preventDefault();
    if (!enEdition || question || enCours.current) return;
    definirRefus(null);
    const saisissables = champs.filter((c) => !estGrise(c, mode, simples));
    const trouvees = Object.fromEntries(
      saisissables.flatMap((c) => {
        const defaut = defautChamp(c, valeurs[c.nom] as Valeur);
        return defaut ? [[c.nom, t(defaut)]] : [];
      }),
    );
    definirErreurs(trouvees);
    const fautif = saisissables.find((c) => trouvees[c.nom]);
    if (fautif) {
      saisies.current.get(fautif.nom)?.focus();
      return;
    }
    const textes: Enregistrement = {};
    const corps: Record<string, unknown> = {};
    for (const c of saisissables) {
      const brute = simples[c.nom] as string | boolean;
      const envoyee = typeof brute === "string" ? brute.trim() : brute;
      // Un champ vidé en modification part vide ; un champ resté vide ne part pas.
      if (envoyee !== "" || (mode === "modification" && depart[c.nom] !== "")) {
        textes[c.nom] = envoyee;
        corps[c.nom] = c.versServeur && typeof envoyee === "string" ? c.versServeur(envoyee) : envoyee;
      }
    }
    const chemin =
      mode === "modification" && element
        ? cheminDe(element)
        : mode === "duplication" && duplication
          ? duplication.chemin(encodeURIComponent(designation))
          : collection;
    enCours.current = true;
    definirEnvoi(true);
    try {
      const reponse = await appeler(chemin, { methode: mode === "modification" ? "PATCH" : "POST", corps: imbriquer(corps) });
      let recu: Enregistrement;
      if (depuisServeur) {
        recu = depuisServeur(reponse);
      } else {
        recu = { ...simples, ...textes };
        const donnees = (reponse ?? {}) as Record<string, unknown>;
        for (const nom of [cle, ...champs.map((c) => c.nom)]) {
          const valeur = lue(lireChemin(donnees, nom));
          if (valeur !== undefined) recu[nom] = valeur;
        }
      }
      definirElement(recu);
      passer("consultation", { action: "modifier" });
      definirFait(t("fiche.enregistre", { element: String(recu[nom] ?? recu[cle] ?? "") }));
      relire();
    } catch (erreur) {
      const vise = erreur instanceof ErreurApi ? saisissables.find((c) => c.nom === erreur.champ) : undefined;
      if (vise) {
        definirErreurs({ [vise.nom]: messageErreur(erreur, t) });
        saisies.current.get(vise.nom)?.focus();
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
      if (!question && bloqueur.status !== "blocked") fermer();
    } else if (e.key === "Enter" && e.target instanceof HTMLSelectElement) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  }

  const legende = enEdition && champs.some((c) => c.obligatoire);
  const abandon = {
    titre: t("fiche.abandon_question"),
    message: t("fiche.abandon_message"),
    confirmer: t("fiche.abandonner"),
    renoncer: t("fiche.continuer"),
  };

  return (
    <form
      ref={formulaire}
      className="formulaire fiche"
      aria-labelledby={`${id}-titre`}
      onSubmit={valider}
      onKeyDown={auClavier}
      noValidate
    >
      <h2 id={`${id}-titre`} className="titre-section">
        {designation ? t("fiche.titre", { titre, element: affiche }) : titre}
      </h2>
      <p role="status" className="fiche__mode">
        {t(`fiche.mode_${mode}`)}
      </p>
      <div className="formulaire__champs">
        {champs.map((c) => (
          <ChampDeGabarit
            // La zone de liste liée garde l'état de sa recherche : un nouveau mode la remet à neuf.
            key={c.genre === "combo" ? `${c.nom}-${mode}` : c.nom}
            ref={(e) => {
              if (e) saisies.current.set(c.nom, e);
              else saisies.current.delete(c.nom);
            }}
            champ={c}
            valeur={valeurs[c.nom] as Valeur}
            etat={etatDe(c)}
            erreur={erreurs[c.nom]}
            lectureSeule={envoi}
            onChange={(v) => {
              definirSaisie((s) => ({ ...s, [c.nom]: v }));
              definirErreurs((e) => Object.fromEntries(Object.entries(e).filter(([nom]) => nom !== c.nom)));
            }}
          />
        ))}
      </div>
      {legende && <p className="champ__aide">{t("fiche.legende_obligatoire")}</p>}
      {refus && <Message variante="danger">{refus}</Message>}
      {question?.genre === "supprimer" && (
        <Confirmation
          titre={t("fiche.supprimer_question", { element: affiche })}
          message={t("fiche.supprimer_message")}
          confirmer={t("fiche.supprimer_oui")}
          renoncer={t("fiche.supprimer_non")}
          onConfirmer={() => void supprimer()}
          onRenoncer={renoncer}
        />
      )}
      {question?.genre === "fermer" && <Confirmation {...abandon} onConfirmer={onFermer} onRenoncer={renoncer} />}
      {bloqueur.status === "blocked" && !question && (
        <Confirmation {...abandon} onConfirmer={bloqueur.proceed} onRenoncer={bloqueur.reset} />
      )}
      <div className="formulaire__actions">
        {/* Chaque bouton a sa clé : « Modifier » ne doit jamais devenir « Valider » sous le clic. */}
        {enEdition ? (
          <>
            <Bouton key="valider" type="submit" aria-busy={envoi || undefined}>
              {t("commun.valider")}
            </Bouton>
            <Bouton key="annuler" variante="secondaire" disabled={envoi} onClick={annuler}>
              {t("commun.annuler")}
            </Bouton>
          </>
        ) : (
          <>
            {droits.ajouter && (
              <Bouton key="ajouter" data-action="ajouter" disabled={envoi} onClick={() => passer("ajout", { champ: true })}>
                {t("fiche.ajouter")}
              </Bouton>
            )}
            {element && droits.modifier && (
              <Bouton
                key="modifier"
                variante="secondaire"
                data-action="modifier"
                disabled={envoi}
                onClick={() => passer("modification", { champ: true })}
              >
                {t("commun.modifier")}
              </Bouton>
            )}
            {element && droits.dupliquer && (
              <Bouton key="dupliquer" variante="secondaire" disabled={envoi} onClick={() => passer("duplication", { champ: true })}>
                {t("fiche.dupliquer")}
              </Bouton>
            )}
            {element && droits.supprimer && (
              <Bouton
                key="supprimer"
                variante="danger"
                data-action="supprimer"
                aria-busy={envoi || undefined}
                onClick={(e) => {
                  definirRefus(null);
                  definirQuestion({ genre: "supprimer", retour: e.currentTarget });
                }}
              >
                {t("fiche.supprimer")}
              </Bouton>
            )}
            {element && actions}
          </>
        )}
        <Bouton key="fermer" variante="discret" data-action="fermer" disabled={envoi} onClick={fermer}>
          {t("commun.fermer")}
        </Bouton>
        <p role="status" className="formulaire__serie">
          {fait}
        </p>
      </div>
    </form>
  );
}
