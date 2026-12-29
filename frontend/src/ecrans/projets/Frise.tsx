import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate, aujourdhui } from "../../shared/dates";
import { calendrier } from "./calendrier";
import type { Jalon, Projet } from "./donnees";
import { etatJalon } from "./donnees";
import { FeuDuProjet } from "./Etats";

const ETATS = ["fait", "retard", "a_venir"] as const;

/**
 * Une barre par projet, ses jalons dessus (plan, §10.2). Le dessin est un repère : les dates et le
 * compte des jalons sont écrits à côté, et chaque jalon se lit dans la fiche.
 */
export function Frise({ projets }: { projets: Projet[] }) {
  const { t, i18n } = useTranslation();
  const jour = aujourdhui();
  const { place, annees, contient } = calendrier(projets);
  const date = (iso: string) => afficherDate(iso, i18n.language);
  const compte = (jalons: Jalon[]) => {
    const parties = ETATS.map((etat) => ({ etat, nombre: jalons.filter((j) => etatJalon(j, jour) === etat).length }))
      .filter((p) => p.nombre > 0)
      .map((p) => t(`projet.frise_${p.etat}`, { count: p.nombre }));
    return parties.length > 0 ? t("projet.frise_jalons", { liste: parties.join(", ") }) : t("projet.frise_sans_jalon");
  };
  const repere = (j: Jalon) =>
    j.date_reelle
      ? t("projet.repere_fait", { intitule: j.intitule, date: date(j.date_reelle) })
      : t("projet.repere_prevu", { intitule: j.intitule, date: date(j.date_prevue) });
  return (
    <div className="frise">
      <p className="frise__legende muted" aria-hidden="true">
        {ETATS.map((etat) => (
          <span key={etat}>
            <span className={`frise__jalon frise__jalon--${etat}`} /> {t(`projet.legende_${etat}`)}
          </span>
        ))}
        {contient(jour) && (
          <span>
            <span className="frise__trait" /> {t("projet.legende_aujourdhui")}
          </span>
        )}
      </p>
      <div className="frise__rang frise__annees" aria-hidden="true">
        <span />
        <div className="frise__piste">
          {annees.map((a) => (
            <span key={a.annee} className="frise__annee" style={{ insetInlineStart: `${a.place}%` }}>
              {a.annee}
            </span>
          ))}
        </div>
      </div>
      <ul className="frise__projets" aria-label={t("projet.vue_frise")}>
        {projets.map((p) => (
          <li key={p.id} className="frise__rang" data-testid="rang">
            <div className="frise__texte">
              <Link to="/projets/$id" params={{ id: p.id }} className="detail__lien detail__lien--long">
                {p.code} — {p.intitule}
              </Link>
              <FeuDuProjet projet={p} />
              <span className="muted">{t("projet.periode", { debut: date(p.date_debut), fin: date(p.date_fin) })}</span>
              <span className="muted">{compte(p.jalons ?? [])}</span>
            </div>
            <div className="frise__piste" aria-hidden="true">
              {annees.map((a) => (
                <span key={a.annee} className="frise__graduation" style={{ insetInlineStart: `${a.place}%` }} />
              ))}
              <span
                className="frise__barre"
                style={{ insetInlineStart: `${place(p.date_debut)}%`, inlineSize: `${place(p.date_fin) - place(p.date_debut)}%` }}
              />
              {contient(jour) && <span className="frise__aujourdhui" style={{ insetInlineStart: `${place(jour)}%` }} />}
              {p.jalons?.map((j) => (
                <span
                  key={j.id}
                  className={`frise__jalon frise__jalon--${etatJalon(j, jour)}`}
                  title={repere(j)}
                  style={{ insetInlineStart: `${place(j.date_reelle ?? j.date_prevue)}%` }}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
