import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { appeler, ErreurApi } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { Bouton } from "../ui/Bouton";
import { Champ } from "../ui/Champ";
import { Message } from "../ui/Message";
import type { Choix } from "./Formulaire";
import "./formulaire.css";

/** Les limites du serveur (backend/ugp/fichiers.py) : les dire avant d'envoyer évite une longue attente pour rien. */
const TAILLE_MAX = 10 * 1024 * 1024;
const ACCEPTES = ".pdf,.jpg,.jpeg,.png,.xlsx,.docx";

/** Le dépôt d'une pièce, rattachée à un don ou à un projet. L'identifiant est choisi une fois, à l'ouverture. */
export function DepotFichier({
  titre,
  types,
  type: propose,
  rattachement,
  onEnregistre,
  onFermer,
}: {
  titre: string;
  types: Choix[];
  /** Le type le plus probable. */
  type: string;
  /** `don_id`, `projet_id`… */
  rattachement: Record<string, string>;
  onEnregistre: () => void;
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [cle] = useState(() => crypto.randomUUID());
  const [type, definirType] = useState(propose);
  const [fichier, definirFichier] = useState<File | null>(null);
  const [erreur, definirErreur] = useState<string | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const enCours = useRef(false);
  const choix = useRef<HTMLSelectElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  useEffect(() => choix.current?.focus(), []);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (enCours.current) return;
    definirRefus(null);
    if (!fichier || fichier.size === 0 || fichier.size > TAILLE_MAX) {
      definirErreur(!fichier ? t("depot.choisir") : fichier.size === 0 ? t("depot.vide") : t("depot.trop_gros"));
      champ.current?.focus();
      return;
    }
    definirErreur(null);
    enCours.current = true;
    definirEnvoi(true);
    const corps = new FormData();
    for (const [nom, valeur] of Object.entries({ id: cle, type, ...rattachement })) corps.set(nom, valeur);
    corps.set("fichier", fichier);
    try {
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
        <div className="champ">
          <label className="champ__etiquette" htmlFor={`${id}-type`}>
            {t("depot.type")}
          </label>
          <select ref={choix} id={`${id}-type`} className="champ__saisie" value={type} onChange={(e) => definirType(e.target.value)}>
            {types.map((o) => (
              <option key={o.valeur} value={o.valeur}>
                {o.libelle}
              </option>
            ))}
          </select>
        </div>
        <Champ
          ref={champ}
          type="file"
          accept={ACCEPTES}
          etiquette={t("depot.fichier")}
          aide={t("depot.aide")}
          aria-required
          onChange={(e) => {
            definirFichier(e.target.files?.[0] ?? null);
            definirErreur(null);
          }}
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
