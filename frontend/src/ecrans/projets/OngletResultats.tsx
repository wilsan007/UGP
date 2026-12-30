import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import type { Indicateur, Projet } from "./donnees";
import { cheminIndicateurs, ferme, useDroitsProjets } from "./donnees";

/**
 * Les indicateurs de résultats du projet : le départ (figé), la cible en vigueur et la dernière mesure d'une mise à
 * jour **validée**. Une cible se révise par une ligne datée ; le mesuré s'entre avec la mise à jour trimestrielle.
 */
export function OngletResultats({ projet }: { projet: Projet }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsProjets();
  const { zone, ...saisie } = useSaisie<{ indicateur?: Indicateur }>();
  const indicateur = saisie.ouverte?.indicateur;
  const ajoutable = ecrit && !ferme(projet);
  const valeur = (n: string | null, unite: string) => (n === null ? t("commun.sans_objet") : `${n}${unite ? ` ${unite}` : ""}`);
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      <p className="muted">{t("indicateur.intro")}</p>
      {ajoutable && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({})}>
            {t("indicateur.nouveau")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && !indicateur && (
        <Formulaire
          key="nouveau"
          titre={t("indicateur.nouveau")}
          chemin="/indicateurs"
          avecId
          fixe={{ projet_id: projet.id }}
          champs={[
            { nom: "intitule", etiquette: t("indicateur.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
            { nom: "unite", etiquette: t("indicateur.unite"), genre: "texte", maximum: 40, aide: t("indicateur.unite_aide") },
            { nom: "depart", etiquette: t("indicateur.depart"), genre: "montant", obligatoire: true, aide: t("indicateur.depart_aide") },
          ]}
          onEnregistre={(reponse) => saisie.reussir(t("indicateur.ajoute", { intitule: (reponse as Indicateur).intitule }))}
          onFermer={saisie.fermer}
        />
      )}
      {indicateur && (
        <Formulaire
          key={indicateur.id}
          titre={t("indicateur.reviser_titre", { intitule: indicateur.intitule })}
          chemin={`/indicateurs/${indicateur.id}/cibles`}
          avecId
          champs={[
            { nom: "date_effet", etiquette: t("indicateur.date_effet"), genre: "date", obligatoire: true, aide: t("indicateur.date_effet_aide") },
            { nom: "valeur", etiquette: t("indicateur.cible"), genre: "montant", obligatoire: true },
          ]}
          onEnregistre={() => saisie.reussir(t("indicateur.cible_revisee", { intitule: indicateur.intitule }))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Indicateur>
        legende={t("projet.onglet_resultats")}
        chemin={cheminIndicateurs(projet)}
        vide={ajoutable ? t("indicateur.vide_gestion") : t("indicateur.vide")}
        colonnes={[
          {
            cle: "intitule",
            titre: t("indicateur.intitule"),
            cellule: (x) => (
              <span>
                {x.numero}. {x.intitule} {x.unite && <span className="muted">({x.unite})</span>}
              </span>
            ),
          },
          { cle: "depart", titre: t("indicateur.depart"), montant: true, cellule: (x) => valeur(x.depart, x.unite) },
          {
            cle: "cible",
            titre: t("indicateur.cible"),
            montant: true,
            cellule: (x) =>
              x.cible === null ? (
                t("commun.sans_objet")
              ) : (
                <span>
                  {valeur(x.cible, x.unite)}{" "}
                  {x.cible_le && <span className="muted">{t("indicateur.depuis", { date: afficherDate(x.cible_le, i18n.language) })}</span>}
                </span>
              ),
          },
          {
            cle: "mesure",
            titre: t("indicateur.mesure"),
            montant: true,
            cellule: (x) =>
              x.mesure === null ? (
                t("commun.sans_objet")
              ) : (
                <span>
                  {valeur(x.mesure, x.unite)}{" "}
                  <span className="muted">{t("indicateur.mesure_de", { trimestre: x.trimestre_mesure, annee: x.annee_mesure })}</span>
                </span>
              ),
          },
        ]}
        actions={
          ajoutable
            ? (x) => (
                <Bouton
                  variante="discret"
                  aria-label={t("indicateur.reviser_titre", { intitule: x.intitule })}
                  onClick={() => saisie.ouvrir({ indicateur: x })}
                >
                  {t("indicateur.reviser")}
                </Bouton>
              )
            : undefined
        }
      />
    </div>
  );
}
