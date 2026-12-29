import { useTranslation } from "react-i18next";

import { aujourdhui } from "../../shared/dates";
import { formater } from "../../shared/money/montant";
import { useDevises } from "../dons/donnees";
import type { Activite } from "./donnees";
import { EtatDeLActivite, useTrimestres } from "./Etats";
import "./ptba.css";

const TRIMESTRES = [1, 2, 3, 4] as const;

/**
 * Le Gantt des activités d'un plan : une ligne par activité, quatre colonnes (T1 à T4), une barre
 * du premier au dernier trimestre. Le dessin est un repère : l'intitulé, l'état, les trimestres et
 * le budget sont écrits à côté, et la couleur ne porte jamais seule le sens.
 */
export function GanttPtba({ annee, activites }: { annee: number; activites: Activite[] }) {
  const { t, i18n } = useTranslation();
  const { decimales } = useDevises();
  const trimestres = useTrimestres();
  const jour = aujourdhui();
  // Le trimestre en cours ne se marque que sur le plan de l'année courante.
  const courant = Number(jour.slice(0, 4)) === annee ? Math.ceil(Number(jour.slice(5, 7)) / 3) : null;
  const lignes = [...activites].sort((a, b) => a.trimestre_debut - b.trimestre_debut || a.numero - b.numero);
  return (
    <div className="gantt">
      <div className="gantt__entete" aria-hidden="true">
        <span />
        <div className="gantt__trimestres">
          {TRIMESTRES.map((n) => (
            <span key={n} className={n === courant ? "gantt__trimestre gantt__trimestre--courant" : "gantt__trimestre"}>
              {t("activite.trimestre_un", { debut: n })}
            </span>
          ))}
        </div>
      </div>
      <ul className="gantt__lignes" aria-label={t("ptba.vue_gantt")}>
        {lignes.map((activite) => {
          const debut = activite.trimestre_debut;
          const fin = activite.trimestre_fin;
          return (
            <li key={activite.id} className="gantt__ligne" data-testid="gantt-ligne">
              <div className="gantt__texte">
                <span className="gantt__nom">
                  {activite.numero}. {activite.intitule}
                </span>
                <EtatDeLActivite etat={activite.etat} />
                <span className="muted">
                  {activite.don_code} · {trimestres(debut, fin)} ·{" "}
                  {formater(activite.budget, i18n.language, decimales(activite.devise))} {activite.devise}
                </span>
              </div>
              <div className="gantt__piste" aria-hidden="true">
                {TRIMESTRES.map((n) => (
                  <span key={n} className={n === courant ? "gantt__case gantt__case--courant" : "gantt__case"} />
                ))}
                <span
                  className={`gantt__barre gantt__barre--${activite.etat}`}
                  style={{ insetInlineStart: `${(debut - 1) * 25}%`, inlineSize: `${(fin - debut + 1) * 25}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {courant !== null && (
        <p className="muted gantt__legende">{t("ptba.gantt_courant", { trimestre: courant })}</p>
      )}
    </div>
  );
}
