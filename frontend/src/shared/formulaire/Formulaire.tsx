import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { ErreurApi, appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { lireSaisie } from "../money/montant";
import { Bouton } from "../ui/Bouton";
import { Champ } from "../ui/Champ";
import { Message } from "../ui/Message";
import { Combo, IDENTIFIANT_TECHNIQUE } from "./Combo";
import type { SaisieCombo, SourceCombo } from "./Combo";
import { imbriquer } from "./imbriquer";
import { codeSuivant } from "./suivant";
import "./formulaire.css";

export interface Choix {
  valeur: string;
  libelle: string;
}

export interface ChampSaisie {
  /** Le nom du champ pour le serveur. */
  nom: string;
  etiquette: string;
  genre: "texte" | "paragraphe" | "entier" | "montant" | "choix" | "choix_multiples" | "booleen" | "combo" | "date";
  obligatoire?: boolean;
  maximum?: number;
  aide?: string;
  /** Ce que veut dire un choix laissé vide (« Année entière ») ; absent : « À choisir ». */
  libelleVide?: string;
  choix?: Choix[];
  source?: SourceCombo | undefined;
  /** Gardé d'un élément au suivant. */
  conserve?: boolean;
  /** Après enregistrement, propose le code qui suit. */
  suivant?: boolean;
  /** Un combo dont la liste s'ouvre d'un clic, sans rien écrire. */
  parcourir?: boolean;
  /** Ce qu'une modification envoie quand on vide le champ ; absent : `null`. */
  videVaut?: string;
  /** Un secret : se tape à l'aveugle (mot de passe d'un nouveau compte). */
  secret?: boolean;
}

type Valeur = string | boolean | SaisieCombo | string[];
export type Valeurs = Record<string, Valeur>;

const vide = (c: ChampSaisie): Valeur =>
  c.genre === "booleen"
    ? false
    : c.genre === "choix_multiples"
      ? []
      : c.genre === "combo"
        ? { texte: "", choix: null }
        : "";

/** La clé du message à montrer, si la saisie du champ ne peut pas partir. */
function defaut(c: ChampSaisie, valeur: Valeur, langue: string): string | null {
  if (typeof valeur === "boolean") return null;
  if (Array.isArray(valeur)) return valeur.length === 0 && c.obligatoire ? "saisie.obligatoire" : null;
  const texte = typeof valeur === "string" ? valeur : valeur.texte;
  if (!texte.trim()) return c.obligatoire ? "saisie.obligatoire" : null;
  if (c.genre === "montant" && lireSaisie(texte, langue) === null) return "saisie.montant_invalide";
  return typeof valeur !== "string" && !valeur.choix ? "saisie.choisir" : null;
}

/** Ce qu'on montre de l'élément enregistré : le libellé d'un choix, jamais son identifiant technique (un combo garde son code métier). */
function libelleSaisi(
  champ: ChampSaisie | undefined,
  corps: Record<string, string | boolean | string[] | number>,
  valeur: Valeur | undefined,
): string {
  if (!champ) return "";
  const brute = String(corps[champ.nom] ?? "");
  if (champ.genre === "choix") return champ.choix?.find((c) => c.valeur === brute)?.libelle ?? brute;
  // Un combo dont le code est un identifiant technique (un compte utilisateur) : son libellé.
  if (IDENTIFIANT_TECHNIQUE.test(brute) && typeof valeur === "object" && !Array.isArray(valeur))
    return valeur.choix?.libelle ?? valeur.texte;
  return brute;
}

/** Ce qui part au serveur : les textes débarrassés de leurs blancs, les entiers en nombres. */
function corpsDe(
  champs: ChampSaisie[],
  valeurs: Valeurs,
  langue: string,
): Record<string, string | boolean | string[] | number> {
  const corps: Record<string, string | boolean | string[] | number> = {};
  for (const c of champs) {
    const v = valeurs[c.nom] ?? vide(c);
    const brute =
      typeof v === "boolean"
        ? v
        : typeof v === "string"
          ? v.trim()
          : Array.isArray(v)
            ? v
            : (v.choix?.id ?? v.choix?.code ?? "");
    const envoyee =
      c.genre === "entier" && typeof brute === "string" && brute !== ""
        ? Number(brute)
        : c.genre === "montant" && typeof brute === "string" && brute !== ""
          ? (lireSaisie(brute, langue) ?? brute) // une chaîne décimale exacte, jamais un nombre
          : brute;
    const rien = Array.isArray(envoyee) ? envoyee.length === 0 : envoyee === "";
    if (!rien) corps[c.nom] = envoyee;
  }
  return corps;
}

/**
 * La saisie en chaîne de l’UGP : champs typés, erreurs sur le champ en cause, et après chaque
 * enregistrement le formulaire prêt pour l'élément suivant. Tout se fait au clavier.
 */
export function Formulaire({
  titre,
  chemin,
  champs,
  aussiRelire = [],
  intro,
  methode = "POST",
  avecId = false,
  fixe,
  initiales,
  onEnregistre,
  onRefus,
  onFermer,
}: {
  titre: string;
  /** Le chemin de création (POST), qui est aussi celui de la liste à relire. */
  chemin: string;
  champs: ChampSaisie[];
  /** D'autres listes que la création modifie. */
  aussiRelire?: string[] | undefined;
  /** Ce qu'il faut savoir avant de saisir. */
  intro?: string | undefined;
  /** PATCH : on modifie un élément ; un champ facultatif vidé part vide, au lieu d'être tu. */
  methode?: "POST" | "PATCH";
  /** L'écran choisit l'identifiant, une fois par élément saisi : un double envoi donne un refus, pas un doublon (plan, §8.1). */
  avecId?: boolean;
  /** Ce qui part avec la saisie sans se saisir (la décision que le motif accompagne). */
  fixe?: Record<string, string | boolean> | undefined;
  initiales?: Valeurs | undefined;
  /** Une saisie unique : l'appelant ferme le formulaire. Absent : prêt pour l'élément suivant. */
  onEnregistre?: ((reponse: unknown) => void) | undefined;
  /** Un refus que l'écran traite lui-même (une confirmation demandée) : `true` s'il s'en charge. */
  onRefus?: ((erreur: ErreurApi, corps: Record<string, unknown>) => boolean) | undefined;
  onFermer: () => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const id = useId();
  const [valeurs, definirValeurs] = useState<Valeurs>(() => Object.fromEntries(champs.map((c) => [c.nom, initiales?.[c.nom] ?? vide(c)])));
  const [cle, definirCle] = useState(() => crypto.randomUUID());
  const [erreurs, definirErreurs] = useState<Record<string, string>>({});
  const [refus, definirRefus] = useState<string | null>(null);
  const [serie, definirSerie] = useState<{ nombre: number; dernier: string } | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const enCours = useRef(false); // un état n'est pas lu assez tôt pour arrêter un double « Entrée »
  const saisies = useRef(new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>());
  const [curseur, definirCurseur] = useState<{ nom: string } | null>(() => ({ nom: champs[0]?.nom ?? "" }));

  useEffect(() => {
    if (!curseur) return;
    const cible = saisies.current.get(curseur.nom);
    cible?.focus();
    if (cible instanceof HTMLInputElement && cible.type === "text") cible.select();
  }, [curseur]);

  const retenir = (nom: string) => (element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null) => {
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
        const cle = defaut(c, valeurs[c.nom] ?? vide(c), i18n.language);
        return cle ? [[c.nom, t(cle)]] : [];
      }),
    );
    definirErreurs(trouvees);
    const premier = champs.find((c) => trouvees[c.nom]);
    if (premier) {
      definirCurseur({ nom: premier.nom });
      return;
    }
    enCours.current = true;
    definirEnvoi(true);
    const corps = corpsDe(champs, valeurs, i18n.language);
    const vides = methode === "PATCH" ? champs.filter((c) => !(c.nom in corps)).map((c) => [c.nom, c.videVaut ?? null]) : [];
    const envoye = { ...(avecId ? { id: cle } : {}), ...fixe, ...imbriquer(corps), ...Object.fromEntries(vides) };
    try {
      const reponse = await appeler(chemin, { methode, corps: envoye });
      if (onEnregistre) {
        onEnregistre(reponse);
        return;
      }
      definirCle(crypto.randomUUID());
      definirSerie((s) => ({ nombre: (s?.nombre ?? 0) + 1, dernier: libelleSaisi(champs[0], corps, valeurs[champs[0]?.nom ?? ""]) }));
      definirValeurs(
        Object.fromEntries(
          champs.map((c) => [
            c.nom,
            c.conserve ? (valeurs[c.nom] ?? vide(c)) : c.suivant ? codeSuivant(String(corps[c.nom] ?? "")) : vide(c),
          ]),
        ),
      );
      definirCurseur({ nom: champs[0]?.nom ?? "" });
      void client.invalidateQueries({ queryKey: ["liste", chemin] });
      void client.invalidateQueries({ queryKey: ["recherche", chemin] });
      for (const liste of aussiRelire) void client.invalidateQueries({ queryKey: ["liste", liste] });
    } catch (erreur) {
      if (erreur instanceof ErreurApi && onRefus?.(erreur, envoye)) return;
      const vise = erreur instanceof ErreurApi ? champs.find((c) => c.nom === erreur.champ) : undefined;
      if (vise) {
        definirErreurs({ [vise.nom]: messageErreur(erreur, t) });
        definirCurseur({ nom: vise.nom });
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
    } else if (e.key === "Enter" && e.target instanceof HTMLSelectElement) {
      // Le navigateur ne valide pas un formulaire depuis une liste : on le fait pour lui.
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  }

  return (
    <form className="formulaire" aria-labelledby={`${id}-titre`} onSubmit={envoyer} onKeyDown={auClavier} noValidate>
      <h2 id={`${id}-titre`} className="titre-section">
        {titre}
      </h2>
      {intro && <p className="muted">{intro}</p>}
      <div className="formulaire__champs">
        {champs.map((c) => {
          const valeur = valeurs[c.nom] ?? vide(c);
          const erreur = erreurs[c.nom];
          if (c.genre === "combo" && c.source) {
            return (
              <Combo
                key={c.nom}
                ref={retenir(c.nom)}
                etiquette={c.etiquette}
                aide={c.aide}
                source={c.source}
                valeur={valeur as SaisieCombo}
                erreur={erreur}
                lectureSeule={envoi}
                {...(c.parcourir ? { parcourir: true } : {})}
                onChange={(v) => poser(c.nom, v)}
              />
            );
          }
          if (c.genre === "choix_multiples") {
            const choisies = valeur as string[];
            // L'ordre du corps suit l'ordre déclaré des choix, jamais l'ordre des clics.
            const basculer = (valeur: string, oui: boolean) =>
              poser(
                c.nom,
                (c.choix ?? [])
                  .filter((o) => (oui ? choisies.includes(o.valeur) || o.valeur === valeur : choisies.includes(o.valeur) && o.valeur !== valeur))
                  .map((o) => o.valeur),
              );
            return (
              <fieldset key={c.nom} className="champ formulaire__choix">
                <legend className="champ__etiquette">{c.etiquette}</legend>
                {c.choix?.map((o, rang) => (
                  <label key={o.valeur} className="formulaire__case">
                    <input
                      type="checkbox"
                      ref={rang === 0 ? retenir(c.nom) : undefined}
                      checked={choisies.includes(o.valeur)}
                      onChange={(e) => basculer(o.valeur, e.target.checked)}
                    />
                    {o.libelle}
                  </label>
                ))}
                {erreur && (
                  <p className="champ__erreur" role="alert">
                    {erreur}
                  </p>
                )}
              </fieldset>
            );
          }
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
                  <option value="">{c.libelleVide ?? t("saisie.a_choisir")}</option>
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
          if (c.genre === "paragraphe") {
            const idChamp = `${id}-${c.nom}`;
            return (
              <div key={c.nom} className="champ formulaire__large">
                <label className="champ__etiquette" htmlFor={idChamp}>
                  {c.etiquette}
                </label>
                <textarea
                  id={idChamp}
                  ref={retenir(c.nom)}
                  className="champ__saisie formulaire__paragraphe"
                  rows={3}
                  maxLength={c.maximum}
                  aria-required={c.obligatoire || undefined}
                  aria-invalid={erreur ? true : undefined}
                  aria-describedby={erreur ? `${idChamp}-erreur` : undefined}
                  readOnly={envoi}
                  value={valeur as string}
                  onChange={(e) => poser(c.nom, e.target.value)}
                />
                {erreur && (
                  <p id={`${idChamp}-erreur`} className="champ__erreur" role="alert">
                    {erreur}
                  </p>
                )}
              </div>
            );
          }
          return (
            <Champ
              key={c.nom}
              ref={retenir(c.nom)}
              type={c.secret ? "password" : c.genre === "date" ? "date" : "text"}
              etiquette={c.etiquette}
              autoComplete={c.secret ? "new-password" : "off"}
              inputMode={c.genre === "entier" ? "numeric" : c.genre === "montant" ? "decimal" : undefined}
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
        <p role="status" className="formulaire__serie">
          {serie && t("saisie.enregistre", { element: serie.dernier, nombre: serie.nombre })}
        </p>
      </div>
    </form>
  );
}
