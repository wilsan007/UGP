import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { Combo } from "../../shared/formulaire/Combo";
import type { SaisieCombo } from "../../shared/formulaire/Combo";
import type { Projet } from "../projets/donnees";

/** Le projet dont on veut le plan ; le choisir l'ouvre. */
export function ChoixProjet({ etiquette, projet }: { etiquette: string; projet?: Projet }) {
  const naviguer = useNavigate();
  const [valeur, definirValeur] = useState<SaisieCombo>(() =>
    projet
      ? { texte: `${projet.code} — ${projet.intitule}`, choix: { id: projet.id, code: projet.code, libelle: projet.intitule } }
      : { texte: "", choix: null },
  );
  return (
    <Combo
      etiquette={etiquette}
      parcourir
      source={{ chemin: "/projets", option: (p: Projet) => ({ id: p.id, code: p.code, libelle: p.intitule }) }}
      valeur={valeur}
      onChange={(v) => {
        definirValeur(v);
        const id = v.choix?.id;
        if (id && id !== projet?.id) void naviguer({ to: "/ptba", search: { projet: id } });
      }}
    />
  );
}
