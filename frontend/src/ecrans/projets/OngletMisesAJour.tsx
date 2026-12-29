import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { aujourdhui } from "../../shared/dates";
import { PAR_PAGE } from "../../shared/liste/recherche";
import { Tableau } from "../../shared/liste/Tableau";
import { Bouton } from "../../shared/ui/Bouton";
import type { MiseAJour, Projet } from "./donnees";
import { cheminMisesAJour, ferme, trimestrePropose, trimestresCommences, useDroitsProjets, useMisesAJour } from "./donnees";
import { EtatDeLaMiseAJour, usePourcent } from "./Etats";

/** Les mises à jour trimestrielles du projet, et le trimestre à remplir. */
export function OngletMisesAJour({ projet }: { projet: Projet }) {
  const { t } = useTranslation();
  const { pourcent } = usePourcent();
  const { saisit } = useDroitsProjets();
  return (
    <div className="detail__zone">
      <p className="muted">{t("maj.intro")}</p>
      {saisit(projet) && !ferme(projet) && <ChoixTrimestre projet={projet} />}
      <Tableau<MiseAJour>
        legende={t("projet.onglet_mises_a_jour")}
        chemin={cheminMisesAJour(projet)}
        vide={t("maj.vide")}
        colonnes={[
          {
            cle: "trimestre",
            titre: t("maj.trimestre"),
            cellule: (m) => (
              <Link
                to="/projets/$id/mise-a-jour"
                params={{ id: projet.id }}
                search={{ annee: m.annee, trimestre: m.trimestre }}
                className="detail__lien"
              >
                {t("maj.periode", { trimestre: m.trimestre, annee: m.annee })}
              </Link>
            ),
          },
          { cle: "avancement", titre: t("projet.avancement"), montant: true, cellule: (m) => pourcent(m.avancement_global) },
          { cle: "realisations", titre: t("maj.realisations"), cellule: (m) => m.realisations || t("commun.non_renseigne") },
          { cle: "difficultes", titre: t("maj.difficultes"), cellule: (m) => m.difficultes || t("maj.aucune_difficulte") },
          { cle: "etat", titre: t("projet.etat"), cellule: (m) => <EtatDeLaMiseAJour etat={m.statut} /> },
        ]}
      />
    </div>
  );
}

/** Seuls les trimestres sans mise à jour : les autres s'ouvrent depuis le tableau. */
function ChoixTrimestre({ projet }: { projet: Projet }) {
  const { t } = useTranslation();
  const id = useId();
  const naviguer = useNavigate();
  const { data } = useMisesAJour(projet);
  const [choisi, definirChoisi] = useState<string | null>(null);
  if (!data) return null;
  const jour = aujourdhui();
  const connues = new Set(data.lignes.map((m) => `${m.annee}-${m.trimestre}`));
  // La liste s'arrête à une page : au-delà, on ne sait plus si un trimestre manque.
  const manquants = trimestresCommences(projet.date_debut, projet.date_fin, jour)
    .slice(0, PAR_PAGE)
    .filter((m) => !connues.has(`${m.annee}-${m.trimestre}`));
  const propose = trimestrePropose(manquants, jour);
  if (!propose) return null;
  const retenu = manquants.find((m) => `${m.annee}-${m.trimestre}` === choisi) ?? propose;
  return (
    <div className="maj__choix">
      <div className="champ">
        <label className="champ__etiquette" htmlFor={id}>
          {t("maj.a_remplir")}
        </label>
        <select id={id} className="champ__saisie" value={`${retenu.annee}-${retenu.trimestre}`} onChange={(e) => definirChoisi(e.target.value)}>
          {manquants.map((m) => (
            <option key={`${m.annee}-${m.trimestre}`} value={`${m.annee}-${m.trimestre}`}>
              {t("maj.periode", { ...m })}
            </option>
          ))}
        </select>
      </div>
      <Bouton onClick={() => void naviguer({ to: "/projets/$id/mise-a-jour", params: { id: projet.id }, search: { ...retenu } })}>{t("maj.remplir")}</Bouton>
    </div>
  );
}
