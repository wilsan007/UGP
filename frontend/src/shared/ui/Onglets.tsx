import { useId, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";

/** Des onglets au clavier : une seule étape de tabulation, puis les flèches, Début et Fin. */
export function Onglets<T extends string>({
  nom,
  onglets,
  actif,
  onChange,
  children,
}: {
  nom: string;
  onglets: { code: T; titre: string }[];
  actif: T;
  onChange: (code: T) => void;
  /** Le contenu de l'onglet actif. */
  children: ReactNode;
}) {
  const id = useId();
  const barre = useRef<HTMLDivElement>(null);
  function auClavier(e: KeyboardEvent) {
    const rang = onglets.findIndex((o) => o.code === actif);
    const dernier = onglets.length - 1;
    const vise = { ArrowRight: rang === dernier ? 0 : rang + 1, ArrowLeft: rang === 0 ? dernier : rang - 1, Home: 0, End: dernier }[e.key];
    const cible = vise === undefined ? undefined : onglets[vise];
    if (!cible) return;
    e.preventDefault();
    onChange(cible.code);
    barre.current?.querySelector<HTMLElement>(`[data-code="${cible.code}"]`)?.focus();
  }
  return (
    <>
      <div ref={barre} className="subtabs all onglets" role="tablist" aria-label={nom} onKeyDown={auClavier}>
        {onglets.map((o) => (
          <button
            key={o.code}
            type="button"
            role="tab"
            id={`${id}-${o.code}`}
            data-code={o.code}
            aria-selected={o.code === actif}
            aria-controls={`${id}-panneau`}
            tabIndex={o.code === actif ? 0 : -1}
            className={o.code === actif ? "tab active" : "tab"}
            onClick={() => onChange(o.code)}
          >
            {o.titre}
          </button>
        ))}
      </div>
      <div id={`${id}-panneau`} role="tabpanel" aria-labelledby={`${id}-${actif}`}>
        {children}
      </div>
    </>
  );
}
