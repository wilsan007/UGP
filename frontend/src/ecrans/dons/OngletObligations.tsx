import { useTranslation } from "react-i18next";

import { afficherDate, aujourdhui } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Pastille } from "../../shared/ui/Pastille";
import type { Don, Obligation } from "./donnees";
import { useDroitsDons } from "./donnees";

/** Ce que la convention demande au bénéficiaire. Une obligation se remplit même après la clôture (rapport final). */
export function OngletObligations({ don }: { don: Don }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsDons();
  const { zone, ...saisie } = useSaisie<{ obligation?: Obligation }>();
  const obligation = saisie.ouverte?.obligation;
  const ouvrable = ecrit && don.statut !== "annule";
  const date = (iso: string) => afficherDate(iso, i18n.language);
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {ouvrable && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({})}>
            {t("obligation.nouvelle")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && !obligation && (
        <Formulaire
          key="nouvelle"
          titre={t("obligation.nouvelle")}
          chemin={`/dons/${don.id}/obligations`}
          avecId
          champs={[
            { nom: "intitule", etiquette: t("obligation.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
            { nom: "echeance", etiquette: t("obligation.echeance"), genre: "date", obligatoire: true },
          ]}
          onEnregistre={() => saisie.reussir(t("obligation.faite"))}
          onFermer={saisie.fermer}
        />
      )}
      {obligation && (
        <Formulaire
          key={obligation.id}
          titre={t("obligation.remplir_titre", { intitule: obligation.intitule })}
          chemin={`/obligations/${obligation.id}`}
          methode="PATCH"
          champs={[{ nom: "remplie_le", etiquette: t("obligation.remplie_le"), genre: "date", obligatoire: true }]}
          initiales={{ remplie_le: aujourdhui() }}
          onEnregistre={() => saisie.reussir(t("obligation.remplie_faite"))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Obligation>
        legende={t("don.onglet_obligations")}
        chemin={`/dons/${don.id}/obligations`}
        vide={ouvrable ? t("obligation.vide_gestion") : t("obligation.vide")}
        colonnes={[
          { cle: "intitule", titre: t("obligation.intitule"), cellule: (o) => o.intitule },
          { cle: "echeance", titre: t("obligation.echeance"), cellule: (o) => date(o.echeance) },
          {
            cle: "etat",
            titre: t("don.etat"),
            cellule: (o) =>
              o.remplie_le ? (
                <Pastille variante="succes">{t("obligation.remplie", { date: date(o.remplie_le) })}</Pastille>
              ) : o.echeance < aujourdhui() ? (
                <Pastille variante="attention">{t("versement.en_retard")}</Pastille>
              ) : (
                <Pastille>{t("obligation.a_remplir")}</Pastille>
              ),
          },
        ]}
        actions={
          ouvrable
            ? (o) =>
                o.remplie_le ? null : (
                  <Bouton
                    variante="discret"
                    aria-label={t("obligation.remplir_titre", { intitule: o.intitule })}
                    onClick={() => saisie.ouvrir({ obligation: o })}
                  >
                    {t("obligation.remplir")}
                  </Bouton>
                )
            : undefined
        }
      />
    </div>
  );
}
