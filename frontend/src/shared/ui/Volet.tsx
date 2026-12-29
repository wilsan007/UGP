import { useEffect, useRef, useState, type ReactNode } from "react";

import { amener } from "./ecran";
import "./ui.css";

/**
 * Le détail qu'on vient d'ouvrir. Il est dessiné sous la liste (ou au-dessus), souvent hors de
 * l'écran : sans cela, « Ouvrir » semble ne rien faire. Le volet se place à l'écran et prend le
 * curseur. À poser autour du détail, avec la ligne ouverte pour `key` : autre ligne, autre volet.
 * Un formulaire toujours affiché, qu'un bouton de ligne pré-remplit, n'a pas à être reconstruit :
 * `actif` le laisse au repos tant qu'aucune ligne n'est reprise, `cible` dit laquelle l'est.
 */
export function Volet({ actif = true, cible, children }: { actif?: boolean; cible?: unknown; children: ReactNode }) {
  const volet = useRef<HTMLDivElement>(null);
  // Le bouton qui a ouvert le détail, relevé avant que celui-ci ne prenne le curseur : le recliquer
  // ne change rien à l'écran, il faut pourtant y retourner.
  const [ouverture, definirOuverture] = useState(() => ({ cible, origine: document.activeElement }));
  if (ouverture.cible !== cible) definirOuverture({ cible, origine: document.activeElement });

  useEffect(() => {
    const element = volet.current;
    if (!actif || !element) return;
    presenter(element);

    // Le contenu arrive après coup, et la page était peut-être trop courte pour défiler jusqu'au
    // détail : on le replace deux secondes durant, ou jusqu'à la fin du chargement. Pas au-delà.
    const enChargement = () => !element.firstElementChild || element.querySelector(".chargement") !== null;
    let attendu = true;
    const guetteur = new MutationObserver(() => {
      if (enChargement()) return;
      amener(element, "start");
      if (!attendu) guetteur.disconnect();
    });
    guetteur.observe(element, { childList: true, subtree: true });
    const delai = window.setTimeout(() => {
      attendu = false;
      if (!enChargement()) guetteur.disconnect();
    }, 2000);

    // Un bouton d'envoi est laissé de côté : son échec doit rester lisible près du formulaire.
    const { origine } = ouverture;
    const bouton = origine instanceof HTMLButtonElement && origine.type === "button" ? origine : null;
    const rappeler = () => requestAnimationFrame(() => presenter(element));
    bouton?.addEventListener("click", rappeler);
    return () => {
      window.clearTimeout(delai);
      guetteur.disconnect();
      bouton?.removeEventListener("click", rappeler);
    };
  }, [actif, ouverture]);

  return (
    <div ref={volet} className="volet" tabIndex={-1}>
      {children}
    </div>
  );
}

/** Porte le curseur sur le détail et le montre. Un champ du détail qui l'a déjà pris le garde. */
function presenter(element: HTMLElement) {
  if (!element.contains(document.activeElement)) element.focus({ preventScroll: true });
  amener(element, "start");
}
