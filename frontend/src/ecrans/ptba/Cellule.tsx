import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";

/** Où se trouve une cellule, pour passer de l'une à l'autre au clavier. */
export interface Place {
  ligne: number;
  colonne: number;
}

/**
 * Le clavier du tableau, comme dans un tableur : Entrée et les flèches haut et bas changent de ligne,
 * gauche et droite changent de cellule une fois au bord du texte. Une liste garde ses flèches.
 */
export function deplacer(e: KeyboardEvent<HTMLElement>): void {
  const cellule = e.target;
  if (e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
  if (!(cellule instanceof HTMLInputElement || cellule instanceof HTMLTextAreaElement || cellule instanceof HTMLSelectElement)) return;
  if (cellule.dataset.ligne === undefined) return;
  const texte = cellule instanceof HTMLSelectElement ? null : cellule;
  const auDebut = texte?.selectionStart === 0;
  const aLaFin = texte?.selectionEnd === texte?.value.length;
  let [ligne, colonne] = [Number(cellule.dataset.ligne), Number(cellule.dataset.colonne)];
  if (e.key === "Enter") ligne += e.shiftKey ? -1 : 1;
  else if (!texte || e.shiftKey) return;
  else if (e.key === "ArrowDown" && aLaFin) ligne += 1;
  else if (e.key === "ArrowUp" && auDebut) ligne -= 1;
  else if (e.key === "ArrowRight" && aLaFin) colonne += 1;
  else if (e.key === "ArrowLeft" && auDebut) colonne -= 1;
  else return;
  const cible = e.currentTarget.querySelector<HTMLElement>(`[data-ligne="${ligne}"][data-colonne="${colonne}"]`);
  if (cible || e.key === "Enter") e.preventDefault(); // Entrée n'ajoute jamais de ligne à un intitulé
  if (!cible) return;
  cible.focus();
  if (cible instanceof HTMLInputElement || cible instanceof HTMLTextAreaElement) cible.select();
}

/**
 * Une cellule qui s'enregistre quand on la quitte. Refusée, elle garde ce qui a été tapé, avec le motif
 * dessous ; Échap rend la valeur enregistrée.
 */
export function Cellule({
  nom,
  valeur,
  place,
  genre = "texte",
  maximum,
  choix,
  suffixe,
  facultatif = false,
  verifier,
  onEnregistrer,
  onErreur,
}: {
  /** Le nom lu : la colonne et la ligne. */
  nom: string;
  /** Ce que le serveur connaît, écrit comme on le taperait. */
  valeur: string;
  place: Place;
  genre?: "texte" | "montant" | "choix";
  maximum?: number;
  choix?: { valeur: string; libelle: string }[];
  suffixe?: string;
  /** Peut se vider. */
  facultatif?: boolean;
  /** Le motif d'un texte qui ne peut pas partir. */
  verifier?: (texte: string) => string | null;
  onEnregistrer: (texte: string) => Promise<void>;
  /** Le tableau sait ainsi s'il reste une cellule refusée. */
  onErreur: (enErreur: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [saisi, definirSaisi] = useState<string | null>(null);
  const [erreur, definirErreur] = useState<string | null>(null);
  const envoye = useRef<string | null>(null);
  const texte = saisi ?? valeur;

  const signaler = (motif: string | null) => {
    definirErreur(motif);
    onErreur(motif !== null);
  };
  async function enregistrer(brut: string) {
    const propre = brut.trim();
    if (propre === envoye.current) return;
    if (propre === valeur) {
      definirSaisi(null);
      signaler(null);
      return;
    }
    const motif = propre ? (verifier?.(propre) ?? null) : facultatif ? null : t("saisie.obligatoire");
    if (motif) {
      signaler(motif);
      return;
    }
    envoye.current = propre;
    try {
      await onEnregistrer(propre);
      signaler(null);
      definirSaisi((s) => (s === brut ? null : s)); // ce qui a été tapé depuis reste
    } catch (refus) {
      signaler(messageErreur(refus, t));
    } finally {
      if (envoye.current === propre) envoye.current = null;
    }
  }

  const commun = {
    "aria-label": nom,
    "aria-required": !facultatif,
    "aria-invalid": erreur ? true : undefined,
    "aria-describedby": erreur ? `${id}-erreur` : undefined,
    "data-ligne": place.ligne,
    "data-colonne": place.colonne,
    className: `champ__saisie ptba__saisie ptba__saisie--${genre}`,
    value: texte,
    onBlur: () => void enregistrer(texte),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Enter") void enregistrer(texte); // la dernière ligne n'a pas de suivante où aller
      if (e.key !== "Escape") return;
      definirSaisi(null);
      signaler(null);
    },
  };
  return (
    <div className="ptba__cellule">
      {genre === "choix" ? (
        <select
          {...commun}
          onChange={(e) => {
            definirSaisi(e.target.value);
            void enregistrer(e.target.value);
          }}
        >
          {choix?.map((c) => (
            <option key={c.valeur} value={c.valeur}>
              {c.libelle}
            </option>
          ))}
        </select>
      ) : genre === "montant" ? (
        <span className="ptba__montant">
          <input {...commun} type="text" inputMode="decimal" autoComplete="off" onChange={(e) => definirSaisi(e.target.value)} />
          <span className="montant__devise">{suffixe}</span>
        </span>
      ) : (
        <textarea {...commun} rows={1} maxLength={maximum} onChange={(e) => definirSaisi(e.target.value.replace(/\n/g, " "))} />
      )}
      {erreur && (
        <p id={`${id}-erreur`} className="champ__erreur" role="alert">
          {erreur}
        </p>
      )}
    </div>
  );
}
