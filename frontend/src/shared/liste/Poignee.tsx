import { useEffect, useRef } from "react";
import type { KeyboardEvent, PointerEvent as Appui } from "react";
import { useTranslation } from "react-i18next";

import { LARGEUR_DEFAUT, LARGEUR_MAX, LARGEUR_MIN, LARGEUR_PAS } from "./largeurs";

/** +1 quand aller vers la droite de l'écran élargit la colonne ; -1 en écriture droite-à-gauche. */
const sensDe = (element: Element) => (element.closest("[dir]")?.getAttribute("dir") === "rtl" ? -1 : 1);

/**
 * Le séparateur d'en-tête : on le glisse, ou on le déplace aux flèches ; « Entrée » ou un
 * double-clic rendent la colonne à sa largeur automatique.
 */
export function Poignee({
  colonne,
  largeur,
  onRegler,
}: {
  /** Le titre de la colonne. */
  colonne: string;
  largeur: number | undefined;
  onRegler: (largeur: number | null) => void;
}) {
  const { t } = useTranslation();
  const lacher = useRef<(() => void) | null>(null);
  useEffect(() => () => lacher.current?.(), []);

  const actuelle = (poignee: Element) => largeur ?? (poignee.parentElement?.getBoundingClientRect().width || LARGEUR_DEFAUT);

  function auClavier(e: KeyboardEvent<HTMLSpanElement>) {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const pas = (e.key === "ArrowRight" ? LARGEUR_PAS : -LARGEUR_PAS) * sensDe(e.currentTarget);
      onRegler(actuelle(e.currentTarget) + pas);
    } else if (e.key === "Enter") {
      e.preventDefault();
      onRegler(null);
    }
  }

  function auGlisser(e: Appui<HTMLSpanElement>) {
    if (e.button !== 0) return;
    e.preventDefault(); // sinon le glissement sélectionne le texte de la table
    e.currentTarget.focus();
    lacher.current?.();
    const depart = { x: e.clientX, largeur: actuelle(e.currentTarget), sens: sensDe(e.currentTarget) };
    const bouger = (m: PointerEvent) => onRegler(depart.largeur + (m.clientX - depart.x) * depart.sens);
    const finir = () => {
      window.removeEventListener("pointermove", bouger);
      window.removeEventListener("pointerup", finir);
      window.removeEventListener("pointercancel", finir);
      lacher.current = null;
    };
    window.addEventListener("pointermove", bouger);
    window.addEventListener("pointerup", finir);
    window.addEventListener("pointercancel", finir);
    lacher.current = finir;
  }

  return (
    <span
      className="liste__poignee"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t("liste.largeur", { colonne })}
      aria-valuenow={largeur ?? LARGEUR_DEFAUT}
      aria-valuemin={LARGEUR_MIN}
      aria-valuemax={LARGEUR_MAX}
      aria-valuetext={largeur === undefined ? t("liste.largeur_auto") : t("liste.largeur_pixels", { nombre: largeur })}
      onKeyDown={auClavier}
      onPointerDown={auGlisser}
      onDoubleClick={() => onRegler(null)}
    />
  );
}
