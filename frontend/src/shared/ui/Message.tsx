import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { amener } from "./ecran";
import "./ui.css";

type Variante = "info" | "succes" | "attention" | "danger";

/**
 * Un message à l'utilisateur. Le type est écrit en toutes lettres (« Erreur », « Attention ») :
 * la couleur ne porte jamais seule le sens. Une erreur ou une attention est annoncée tout de suite
 * aux lecteurs d'écran ; le reste, poliment.
 *
 * Celui qui rend compte d'un geste — un refus, une confirmation — doit être vu : paru hors de l'écran
 * (en haut d'une page qu'on a fait défiler), il y est amené. C'est le cas d'une erreur et d'un succès ;
 * `resultat={false}` les en dispense pour un constat affiché avec l'écran, et `resultat` y soumet une
 * mise en garde ou une information.
 */
export function Message({
  variante,
  resultat = variante === "danger" || variante === "succes",
  children,
}: {
  variante: Variante;
  resultat?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const boite = useRef<HTMLDivElement>(null);
  const montre = useRef<string | null>(null);
  // Après chaque rendu, mais seul un texte nouveau déplace la page : un redessin ne la ramène pas.
  useEffect(() => {
    const element = boite.current;
    if (!resultat || !element || element.textContent === montre.current) return;
    montre.current = element.textContent;
    amener(element, "nearest");
  });
  const urgent = variante === "danger" || variante === "attention";
  return (
    <div ref={boite} className={`message message--${variante}`} role={urgent ? "alert" : "status"}>
      <strong className="message__type">{t(`message.${variante}`)}</strong>
      <span>{children}</span>
    </div>
  );
}
