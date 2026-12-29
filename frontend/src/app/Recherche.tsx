import { useNavigate } from "@tanstack/react-router";
import type { KeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Moi } from "../shared/session/types";
import { Icon } from "../shared/ui/icons";
import { ecransVisibles } from "./ecrans";
import type { Ecran } from "./ecrans";

/** « Décaissement » se trouve aussi en tapant « decaissement ». */
const simplifier = (texte: string) => texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** La recherche d'un écran (Ctrl/⌘ + K). Un `<dialog>` : le navigateur garde le curseur dedans et le rend à la sortie. */
export function Recherche({ moi, onFermer }: { moi: Moi; onFermer: () => void }) {
  const { t } = useTranslation();
  const naviguer = useNavigate();
  const id = useId();
  const boite = useRef<HTMLDialogElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const [texte, definirTexte] = useState("");
  const [rang, definirRang] = useState(0);
  useEffect(() => {
    const dialogue = boite.current;
    dialogue?.showModal();
    champ.current?.focus();
    return () => dialogue?.close();
  }, []);

  const cherche = simplifier(texte);
  const trouves = ecransVisibles(moi).filter((e) => simplifier(`${t(`ecran.${e.code}`)} ${t(`ecran.${e.code}_mots`)}`).includes(cherche));
  const actif = trouves[Math.min(rang, trouves.length - 1)];

  function ouvrir(ecran: Ecran) {
    onFermer();
    void naviguer({ to: ecran.chemin });
  }
  function touche(e: KeyboardEvent) {
    if (e.key === "Enter" && actif) {
      e.preventDefault();
      ouvrir(actif);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && trouves.length > 0) {
      e.preventDefault();
      const pas = e.key === "ArrowDown" ? 1 : trouves.length - 1;
      definirRang((Math.min(rang, trouves.length - 1) + pas) % trouves.length);
    }
  }

  return (
    <dialog
      ref={boite}
      className="modal palette"
      aria-labelledby={`${id}-titre`}
      onClose={onFermer}
      onClick={(e) => {
        if (e.target === boite.current) onFermer(); // le voile autour de la boîte
      }}
    >
      <div className="modal-body">
        <h2 id={`${id}-titre`}>{t("recherche.titre")}</h2>
        <div className="palette-input">
          <Icon name="search" />
          <input
            ref={champ}
            role="combobox"
            aria-label={t("recherche.champ")}
            aria-expanded="true"
            aria-controls={`${id}-liste`}
            aria-activedescendant={actif ? `${id}-${actif.code}` : undefined}
            autoComplete="off"
            placeholder={t("recherche.champ")}
            value={texte}
            onChange={(e) => {
              definirTexte(e.target.value);
              definirRang(0);
            }}
            onKeyDown={touche}
          />
          <button type="button" className="icon-btn" aria-label={t("commun.fermer")} onClick={onFermer}>
            <Icon name="close" />
          </button>
        </div>
        <div role="listbox" id={`${id}-liste`} aria-label={t("recherche.resultats")}>
          {trouves.map((e) => (
            <div
              key={e.code}
              id={`${id}-${e.code}`}
              role="option"
              aria-selected={e === actif}
              className="palette-item"
              onClick={() => ouvrir(e)}
            >
              <Icon name={e.code} />
              <span>{t(`ecran.${e.code}`)}</span>
            </div>
          ))}
        </div>
        <p role="status" className={trouves.length === 0 ? "muted palette-none" : "visually-hidden"}>
          {trouves.length === 0 ? t("recherche.vide") : t("recherche.nombre", { count: trouves.length })}
        </p>
      </div>
    </dialog>
  );
}
