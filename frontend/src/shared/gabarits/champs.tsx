import { useId } from "react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Combo } from "../formulaire/Combo";
import type { SaisieCombo, SourceCombo } from "../formulaire/Combo";
import type { ChampSaisie, Choix } from "../formulaire/Formulaire";
import { Champ } from "../ui/Champ";
import "../formulaire/formulaire.css";
import "./gabarits.css";

/** Les genres de champ du manuel : saisie, zone de liste, case à cocher, cases à options. */
export type GenreChamp = "texte" | "date" | "choix" | "options" | "booleen" | "combo";

export interface ChampGabarit extends Omit<ChampSaisie, "genre" | "conserve" | "suivant"> {
  genre: GenreChamp;
  /** L'identifiant de l'entrée du registre de parité (`M02-E-013`), quand le champ en a une. */
  parite?: string;
  /**
   * Ce que veut dire un champ laissé vide (« première période », « tous les tiers ») : le libellé du
   * choix vide d'une zone de liste, l'invite d'une recherche. Absent : « À choisir ».
   */
  libelleVide?: string;
  /** Les choix selon la valeur des AUTRES champs : les activités dépendent du projet choisi. */
  choixSelon?: (valeurs: Record<string, Valeur>) => Choix[];
  /** Une recherche (`combo`) dont la liste s'ouvre d'un clic et se parcourt avant d'écrire. */
  parcourir?: boolean;
  /** La source d'une recherche selon les AUTRES champs : les sections d'un axe dépendent de l'axe choisi. */
  sourceSelon?: (valeurs: Record<string, Valeur>) => SourceCombo;
}

export type Valeur = string | boolean | SaisieCombo;

/** Ce qu'un champ déclare à l'écran (voir `CHARTE_PARITE.md`). */
export type EtatChamp = "grise" | "obligatoire" | "propose" | "libre";

/** La valeur d'un enregistrement telle que le champ la tient. */
export function valeurDe(champ: ChampGabarit, brute: string | boolean | undefined): Valeur {
  if (champ.genre === "booleen") return brute === true;
  const texte = typeof brute === "string" ? brute : "";
  if (champ.genre !== "combo") return texte;
  return { texte, choix: texte ? { code: texte, libelle: texte } : null };
}

/** La valeur simple d'un champ : pour une zone de liste liée, le code choisi. */
export function valeurSimple(valeur: Valeur): string | boolean {
  if (typeof valeur !== "object") return valeur;
  return valeur.choix?.code ?? valeur.texte;
}

/** La clé du message à montrer, si la saisie du champ ne peut pas partir. */
export function defautChamp(champ: ChampGabarit, valeur: Valeur): string | null {
  if (typeof valeur === "boolean") return null;
  const texte = typeof valeur === "string" ? valeur : valeur.texte;
  if (!texte.trim()) return champ.obligatoire ? "saisie.obligatoire" : null;
  return typeof valeur !== "string" && !valeur.choix ? "saisie.choisir" : null;
}

type Saisie = HTMLInputElement | HTMLSelectElement;

/** Un champ d'un gabarit, dans l'un des quatre états de la charte. */
export function ChampDeGabarit({
  champ,
  valeur,
  etat,
  erreur,
  lectureSeule = false,
  onChange,
  ref,
}: {
  champ: ChampGabarit;
  valeur: Valeur;
  etat: EtatChamp;
  erreur?: string | undefined;
  /** Pendant un envoi : le champ ne change plus, sans devenir « grisé ». */
  lectureSeule?: boolean;
  onChange: (valeur: Valeur) => void;
  ref?: (element: Saisie | null) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const grise = etat === "grise";
  const aide = [champ.aide, etat === "propose" ? t("fiche.propose") : undefined].filter(Boolean).join(" ");
  const idAide = `${id}-aide`;
  const idErreur = `${id}-erreur`;
  const decrit = [aide ? idAide : null, erreur ? idErreur : null].filter(Boolean).join(" ") || undefined;
  const requis = etat !== "grise" && champ.obligatoire ? true : undefined;
  const messages = (
    <>
      {aide && (
        <p id={idAide} className="champ__aide">
          {aide}
        </p>
      )}
      {erreur && (
        <p id={idErreur} className="champ__erreur" role="alert">
          {erreur}
        </p>
      )}
    </>
  );

  let corps;
  if (champ.genre === "booleen") {
    corps = (
      <div className="champ">
        <label className="formulaire__case">
          <input
            type="checkbox"
            ref={ref as Ref<HTMLInputElement>}
            checked={valeur === true}
            disabled={grise || lectureSeule}
            aria-describedby={decrit}
            onChange={(e) => onChange(e.target.checked)}
          />
          {champ.etiquette}
        </label>
        {messages}
      </div>
    );
  } else if (champ.genre === "options") {
    corps = (
      <fieldset className="champ gabarit__options" disabled={grise || lectureSeule} aria-describedby={decrit}>
        <legend className="champ__etiquette">{champ.etiquette}</legend>
        {champ.choix?.map((o, rang) => (
          <label key={o.valeur} className="formulaire__case">
            <input
              type="radio"
              name={id}
              ref={rang === 0 ? (ref as Ref<HTMLInputElement>) : undefined}
              checked={valeur === o.valeur}
              onChange={() => onChange(o.valeur)}
            />
            {o.libelle}
          </label>
        ))}
        {messages}
      </fieldset>
    );
  } else if (champ.genre === "choix") {
    corps = (
      <div className="champ">
        <label className="champ__etiquette" htmlFor={id}>
          {champ.etiquette}
        </label>
        <select
          id={id}
          ref={ref as Ref<HTMLSelectElement>}
          className="champ__saisie"
          disabled={grise || lectureSeule}
          aria-required={requis}
          aria-invalid={erreur ? true : undefined}
          aria-describedby={decrit}
          value={valeur as string}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{grise ? "" : (champ.libelleVide ?? t("saisie.a_choisir"))}</option>
          {champ.choix?.map((o) => (
            <option key={o.valeur} value={o.valeur}>
              {o.libelle}
            </option>
          ))}
        </select>
        {messages}
      </div>
    );
  } else if (champ.genre === "combo" && champ.source && !grise) {
    corps = (
      <Combo
        ref={ref as Ref<HTMLInputElement>}
        etiquette={champ.etiquette}
        aide={aide || undefined}
        source={champ.source}
        valeur={valeur as SaisieCombo}
        erreur={erreur}
        lectureSeule={lectureSeule}
        parcourir={champ.parcourir === true}
        placeholder={champ.libelleVide}
        onChange={onChange}
      />
    );
  } else {
    const texte = typeof valeur === "object" ? valeur.texte : String(valeur);
    corps = (
      <Champ
        ref={ref as Ref<HTMLInputElement>}
        type={champ.genre === "date" ? "date" : "text"}
        etiquette={champ.etiquette}
        autoComplete="off"
        maxLength={champ.maximum}
        aria-required={requis}
        readOnly={grise || lectureSeule}
        value={texte}
        onChange={(e) => onChange(e.target.value)}
        {...(aide ? { aide } : {})}
        {...(erreur ? { erreur } : {})}
      />
    );
  }

  return (
    <div
      className="gabarit__champ"
      data-etat={etat}
      data-obligatoire={requis}
      {...(champ.parite ? { "data-parite": champ.parite } : {})}
    >
      {corps}
    </div>
  );
}
