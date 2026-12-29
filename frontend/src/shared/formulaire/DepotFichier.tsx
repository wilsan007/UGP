import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { appeler, ErreurApi } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { controler } from "../fichier/controle";
import type { Refus } from "../fichier/controle";
import { tailleLisible } from "../fichier/taille";
import { Bouton } from "../ui/Bouton";
import { Champ } from "../ui/Champ";
import { Message } from "../ui/Message";
import type { Choix } from "./Formulaire";
import "./formulaire.css";

/** Les limites du serveur (backend/ugp/fichiers.py) : les dire avant d'envoyer évite une longue attente pour rien. */
const ACCEPTES = ".pdf,.jpg,.jpeg,.png,.xlsx,.docx";

/** Le dépôt d'une pièce, rattachée à un don ou à un projet. L'identifiant est choisi une fois, à l'ouverture. */
export function DepotFichier({
  titre,
  types,
  type: propose,
  rattachement,
  children,
  onEnregistre,
  onFermer,
}: {
  titre: string;
  types: Choix[];
  /** Le type le plus probable. */
  type: string;
  /** `don_id`, `projet_id`… */
  rattachement: Record<string, string>;
  /** Des champs de plus, envoyés avec le fichier sous leur `name`. */
  children?: ReactNode;
  onEnregistre: () => void;
  onFermer: () => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [cle] = useState(() => crypto.randomUUID());
  const [type, definirType] = useState(propose);
  const [fichier, definirFichier] = useState<File | null>(null);
  const [erreur, definirErreur] = useState<string | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const enCours = useRef(false);
  const formulaire = useRef<HTMLFormElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  // Un fichier choisi en remplace un autre : seul le dernier contrôle dit quelque chose.
  const jeton = useRef(0);
  useEffect(() => formulaire.current?.querySelector<HTMLElement>("select, input, textarea")?.focus(), []);

  function messageRefus(motif: Refus) {
    if (motif === "vide") return t("depot.vide");
    if (motif === "trop_gros") return t("depot.trop_gros");
    if (motif === "type") return t("depot.refus_type");
    return t("depot.refus_contenu");
  }

  async function choisir(f: File | null) {
    const courant = ++jeton.current;
    definirErreur(null);
    definirFichier(null);
    if (!f) return;
    const motif = await controler(f);
    if (courant !== jeton.current) return;
    if (motif) {
      definirErreur(messageRefus(motif));
      champ.current?.focus();
      return;
    }
    definirFichier(f);
  }

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (enCours.current) return;
    const saisis = [...new FormData(formulaire.current ?? undefined)]; // les champs de `children` : ceux d'ici n'ont pas de nom
    definirRefus(null);
    if (!fichier) {
      // Un refus de fichier est déjà dit sous le champ : on ne le remplace pas par « Choisissez un fichier ».
      if (!erreur) definirErreur(t("depot.choisir"));
      champ.current?.focus();
      return;
    }
    enCours.current = true;
    definirEnvoi(true);
    try {
      // Le fichier a pu être choisi avant ce contrôle, ou par un navigateur sans type : on le refait.
      const motif = await controler(fichier);
      if (motif) {
        definirErreur(messageRefus(motif));
        champ.current?.focus();
        return;
      }
      definirErreur(null);
      const corps = new FormData();
      for (const [nom, valeur] of Object.entries({ id: cle, type, ...rattachement })) corps.set(nom, valeur);
      for (const [nom, valeur] of saisis) corps.set(nom, valeur);
      corps.set("fichier", fichier);
      await appeler("/documents", { methode: "POST", corps });
      onEnregistre();
    } catch (echec) {
      if (echec instanceof ErreurApi && echec.champ === "fichier") {
        definirErreur(messageErreur(echec, t));
        champ.current?.focus();
      } else definirRefus(messageErreur(echec, t));
    } finally {
      enCours.current = false;
      definirEnvoi(false);
    }
  }

  return (
    <form
      ref={formulaire}
      className="formulaire"
      aria-labelledby={`${id}-titre`}
      onSubmit={envoyer}
      noValidate
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onFermer();
      }}
    >
      <h2 id={`${id}-titre`} className="titre-section">
        {titre}
      </h2>
      <div className="formulaire__champs">
        {types.length > 1 && (
          <div className="champ">
            <label className="champ__etiquette" htmlFor={`${id}-type`}>
              {t("depot.type")}
            </label>
            <select id={`${id}-type`} className="champ__saisie" value={type} onChange={(e) => definirType(e.target.value)}>
              {types.map((o) => (
                <option key={o.valeur} value={o.valeur}>
                  {o.libelle}
                </option>
              ))}
            </select>
          </div>
        )}
        {children}
        <Champ
          ref={champ}
          type="file"
          accept={ACCEPTES}
          etiquette={t("depot.fichier")}
          aide={fichier ? t("depot.choisi", { nom: fichier.name, taille: tailleLisible(fichier.size, i18n.language, t) }) : t("depot.aide")}
          aria-required
          onChange={(e) => void choisir(e.target.files?.[0] ?? null)}
          {...(erreur ? { erreur } : {})}
        />
      </div>
      {refus && <Message variante="danger">{refus}</Message>}
      <div className="formulaire__actions">
        <Bouton type="submit" aria-busy={envoi || undefined}>
          {envoi ? t("depot.en_cours") : t("depot.envoyer")}
        </Bouton>
        <Bouton variante="secondaire" onClick={onFermer}>
          {t("commun.fermer")}
        </Bouton>
      </div>
    </form>
  );
}
