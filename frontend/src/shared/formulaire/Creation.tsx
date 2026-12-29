import { useRef, useState } from "react";

import { Bouton } from "../ui/Bouton";
import { Formulaire } from "./Formulaire";
import type { ChampSaisie } from "./Formulaire";

/** Le bouton « Nouveau … » et sa saisie ; en la fermant, le curseur revient au bouton. */
export function Creation({
  libelle,
  chemin,
  champs,
  aussiRelire,
}: {
  libelle: string;
  chemin: string;
  champs: ChampSaisie[];
  aussiRelire?: string[];
}) {
  const [ouverte, definirOuverte] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const fermer = () => {
    definirOuverte(false);
    zone.current?.querySelector("button")?.focus();
  };
  return (
    <>
      <div ref={zone}>
        <Bouton aria-expanded={ouverte} onClick={() => definirOuverte(true)}>
          {libelle}
        </Bouton>
      </div>
      {ouverte && <Formulaire titre={libelle} chemin={chemin} champs={champs} aussiRelire={aussiRelire} onFermer={fermer} />}
    </>
  );
}
