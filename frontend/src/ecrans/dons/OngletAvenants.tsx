import { useTranslation } from "react-i18next";

import { afficherDate, aujourdhui } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import type { Avenant, Don } from "./donnees";
import { enCours, useDevises, useDroitsDons } from "./donnees";

/** Les avenants : chacun porte la valeur TOTALE du don et sa nouvelle date de fin. */
export function OngletAvenants({ don }: { don: Don }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsDons();
  const { decimales } = useDevises();
  const { zone, ...saisie } = useSaisie<true>();
  const ouvrable = ecrit && enCours(don);
  const date = (iso: string) => afficherDate(iso, i18n.language);
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {ouvrable && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir(true)}>
            {t("avenant.nouveau")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && (
        <Formulaire
          titre={t("avenant.nouveau")}
          intro={t("avenant.intro")}
          chemin={`/dons/${don.id}/avenants`}
          avecId
          champs={[
            { nom: "date_avenant", etiquette: t("avenant.date"), genre: "date", obligatoire: true },
            { nom: "montant", etiquette: t("avenant.montant_en", { devise: don.devise }), genre: "montant", obligatoire: true },
            { nom: "date_fin", etiquette: t("avenant.fin"), genre: "date", obligatoire: true },
            { nom: "motif", etiquette: t("versement.motif"), genre: "texte", obligatoire: true, maximum: 500 },
          ]}
          initiales={{ date_avenant: aujourdhui(), montant: pourSaisie(don.montant, i18n.language), date_fin: don.date_fin_courante }}
          onEnregistre={() => saisie.reussir(t("avenant.fait"))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Avenant>
        legende={t("don.onglet_avenants")}
        chemin={`/dons/${don.id}/avenants`}
        vide={ouvrable ? t("avenant.vide_gestion") : t("avenant.vide")}
        colonnes={[
          { cle: "numero", titre: t("versement.numero"), cellule: (a) => a.numero },
          { cle: "date", titre: t("avenant.date"), cellule: (a) => date(a.date_avenant) },
          {
            cle: "montant",
            titre: t("avenant.montant"),
            montant: true,
            cellule: (a) => <Montant valeur={a.montant} decimales={decimales(don.devise)} devise={don.devise} />,
          },
          { cle: "fin", titre: t("avenant.fin"), cellule: (a) => date(a.date_fin) },
          { cle: "motif", titre: t("versement.motif"), cellule: (a) => a.motif },
        ]}
      />
    </div>
  );
}
