import { useEffect, useId, useRef } from "react";

import { Bouton } from "../ui/Bouton";
import "./gabarits.css";

/**
 * Une question avant un geste sans retour. Le curseur arrive sur la réponse prudente, et Échap vaut
 * cette réponse.
 */
export function Confirmation({
  titre,
  message,
  confirmer,
  renoncer,
  danger = true,
  onConfirmer,
  onRenoncer,
}: {
  titre: string;
  message: string;
  confirmer: string;
  renoncer: string;
  /** Un geste qui retire ou ferme quelque chose ; `false` pour un geste ordinaire à confirmer. */
  danger?: boolean;
  onConfirmer: () => void;
  onRenoncer: () => void;
}) {
  const id = useId();
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    zone.current?.querySelector<HTMLButtonElement>("[data-prudent]")?.focus();
  }, []);
  return (
    <div
      ref={zone}
      className="confirmation"
      role="alertdialog"
      aria-labelledby={`${id}-titre`}
      aria-describedby={`${id}-message`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onRenoncer();
      }}
    >
      <p id={`${id}-titre`} className="confirmation__titre">
        {titre}
      </p>
      <p id={`${id}-message`}>{message}</p>
      <div className="formulaire__actions">
        <Bouton variante="secondaire" data-prudent="" onClick={onRenoncer}>
          {renoncer}
        </Bouton>
        <Bouton variante={danger ? "danger" : "primaire"} onClick={onConfirmer}>
          {confirmer}
        </Bouton>
      </div>
    </div>
  );
}
