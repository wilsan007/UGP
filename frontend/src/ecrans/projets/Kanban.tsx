import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import type { Projet } from "./donnees";
import { FeuDuProjet, usePourcent } from "./Etats";

const ETAPES = ["identification", "financement", "passation", "execution", "reception", "cloture"] as const;

/**
 * Le Kanban des projets : une colonne par étape, une carte par projet. Chaque carte mène à la fiche —
 * l'étape change dans la fiche, par qui en a le droit (le serveur le décide).
 */
export function Kanban({ projets }: { projets: Projet[] }) {
  const { t } = useTranslation();
  const { pourcent, depense } = usePourcent();
  return (
    <div className="kanban">
      {ETAPES.map((etape) => {
        const colonne = projets.filter((projet) => projet.etape === etape);
        return (
          <section key={etape} className="kanban__colonne" aria-labelledby={`kanban-${etape}`}>
            <h2 id={`kanban-${etape}`} className="kanban__titre">
              {t(`projet.etape_${etape}`)} <span className="kanban__nombre">{colonne.length}</span>
            </h2>
            {colonne.length === 0 ? (
              <p className="muted kanban__vide">{t("projet.kanban_vide")}</p>
            ) : (
              <ul className="kanban__cartes">
                {colonne.map((projet) => (
                  <li key={projet.id} className="kanban__carte" data-testid="carte">
                    <Link to="/projets/$id" params={{ id: projet.id }} className="detail__lien detail__lien--long">
                      {projet.code} — {projet.intitule}
                    </Link>
                    <span className="muted">{projet.entite_nom}</span>
                    <FeuDuProjet projet={projet} />
                    <span className="kanban__chiffres">
                      {t("projet.avancement")} {pourcent(projet.taux_physique)} · {t("projet.depense")} {depense(projet)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
