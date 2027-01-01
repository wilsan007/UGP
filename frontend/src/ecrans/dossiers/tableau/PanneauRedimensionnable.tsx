import { useRef, useState, type MouseEvent, type ReactNode } from "react";

/**
 * Deux panneaux côte à côte, séparés par une poignée qu'on tire — le `ResizablePanel` de Compta : la largeur du
 * panneau de gauche est un pourcentage du cadre (40 à 80 %), et le reste va à droite.
 */
export function PanneauRedimensionnable({
  gauche,
  droite,
  largeurInitiale = 60,
  largeurMin = 40,
  largeurMax = 80,
  etiquette,
}: {
  gauche: ReactNode;
  droite: ReactNode;
  largeurInitiale?: number;
  largeurMin?: number;
  largeurMax?: number;
  etiquette: string;
}) {
  const [largeur, definirLargeur] = useState(largeurInitiale);
  const cadre = useRef<HTMLDivElement>(null);
  const tire = useRef(false);

  function deplacer(e: MouseEvent<HTMLDivElement>) {
    if (!tire.current || !cadre.current) return;
    const boite = cadre.current.getBoundingClientRect();
    definirLargeur(Math.min(largeurMax, Math.max(largeurMin, ((e.clientX - boite.left) / boite.width) * 100)));
  }
  function lacher() {
    tire.current = false;
  }

  return (
    <div
      className="panneaux"
      ref={cadre}
      onMouseMove={deplacer}
      onMouseUp={lacher}
      onMouseLeave={lacher}
    >
      <div className="panneaux__gauche" style={{ inlineSize: `${largeur}%` }}>
        {gauche}
      </div>
      <div
        className="panneaux__poignee"
        role="separator"
        aria-orientation="vertical"
        aria-label={etiquette}
        onMouseDown={() => {
          tire.current = true;
        }}
      />
      <div className="panneaux__droite" style={{ inlineSize: `${100 - largeur}%` }}>
        {droite}
      </div>
    </div>
  );
}
