import { useRef, useState } from "react";

/**
 * Une saisie ouverte par un bouton (« Corriger »). Fermée sans rien faire, elle rend le curseur au
 * bouton ; réussie, elle le pose sur la zone, qui dit ce qui est fait : le bouton, lui, a pu disparaître.
 */
export function useSaisie<T>() {
  const [ouverte, definirOuverte] = useState<T | null>(null);
  const [fait, definirFait] = useState<string | null>(null);
  const [zone, definirZone] = useState<HTMLDivElement | null>(null);
  const origine = useRef<Element | null>(null);
  return {
    ouverte,
    /** Ce qui vient d'être enregistré, en une phrase. */
    fait,
    /** Le `ref` de la zone, à poser avec `tabIndex={-1}`. */
    zone: definirZone,
    ouvrir: (saisie: T) => {
      origine.current = document.activeElement;
      definirFait(null);
      definirOuverte(saisie);
    },
    /** On passe à autre chose : le compte rendu n'a plus lieu d'être. */
    oublier: () => definirFait(null),
    fermer: () => {
      definirOuverte(null);
      if (origine.current instanceof HTMLElement) origine.current.focus();
    },
    reussir: (phrase: string) => {
      definirOuverte(null);
      definirFait(phrase);
      zone?.focus({ preventScroll: true });
    },
  };
}
