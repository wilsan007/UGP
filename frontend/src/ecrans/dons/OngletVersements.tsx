import { useTranslation } from "react-i18next";

import { afficherDate, aujourdhui } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import { Pastille } from "../../shared/ui/Pastille";
import type { Don, Versement } from "./donnees";
import { enCours, ferme, useDevises, useDroitsDons } from "./donnees";

type Saisie = { genre: "prevoir" } | { genre: "reception" | "correction"; versement: Versement };

function EtatVersement({ versement: v }: { versement: Versement }) {
  const { t } = useTranslation();
  if (v.nature === "regularisation") return <Pastille>{t("versement.regularisation")}</Pastille>;
  if (v.decaissement_id) return <Pastille variante="succes">{t("versement.direct")}</Pastille>;
  if (v.date_recue) return <Pastille variante="succes">{t("versement.recu")}</Pastille>;
  if (v.date_prevue < aujourdhui()) return <Pastille variante="attention">{t("versement.en_retard")}</Pastille>;
  return <Pastille>{t("versement.prevu")}</Pastille>;
}

/** Les versements : prévus, puis reçus une fois pour toutes. Une erreur se corrige par une ligne de plus. */
export function OngletVersements({ don }: { don: Don }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsDons();
  const { decimales } = useDevises();
  const { zone, ...saisie } = useSaisie<Saisie>();
  const date = (iso: string | null) => (iso ? afficherDate(iso, i18n.language) : t("versement.pas_recu"));
  const montant = (valeur: string) => <Montant valeur={valeur} decimales={decimales(don.devise)} devise={don.devise} />;
  const ouverte = saisie.ouverte;
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {ecrit && !ferme(don) && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({ genre: "prevoir" })}>
            {t("versement.prevoir")}
          </Bouton>
        </div>
      )}
      {ouverte?.genre === "prevoir" && (
        <Formulaire
          key="prevoir"
          titre={t("versement.prevoir")}
          chemin={`/dons/${don.id}/versements`}
          avecId
          champs={[
            { nom: "date_prevue", etiquette: t("versement.date_prevue"), genre: "date", obligatoire: true },
            { nom: "montant_prevu", etiquette: t("versement.montant_prevu_en", { devise: don.devise }), genre: "montant", obligatoire: true },
          ]}
          onEnregistre={() => saisie.reussir(t("versement.prevu_fait"))}
          onFermer={saisie.fermer}
        />
      )}
      {ouverte?.genre === "reception" && (
        <Formulaire
          key={`reception-${ouverte.versement.id}`}
          titre={t("versement.reception_titre", { numero: ouverte.versement.numero })}
          intro={t("versement.reception_intro")}
          chemin={`/versements/${ouverte.versement.id}/reception`}
          champs={[
            { nom: "date_recue", etiquette: t("versement.date_recue"), genre: "date", obligatoire: true },
            { nom: "montant_recu", etiquette: t("versement.montant_recu_en", { devise: don.devise }), genre: "montant", obligatoire: true },
            { nom: "reference", etiquette: t("versement.reference"), genre: "texte", maximum: 100, aide: t("versement.reference_aide") },
          ]}
          initiales={{ date_recue: aujourdhui(), montant_recu: pourSaisie(ouverte.versement.montant_prevu, i18n.language) }}
          onEnregistre={() => saisie.reussir(t("versement.reception_faite", { numero: ouverte.versement.numero }))}
          onFermer={saisie.fermer}
        />
      )}
      {ouverte?.genre === "correction" && (
        <Formulaire
          key={`correction-${ouverte.versement.id}`}
          titre={t("versement.corriger_titre", { numero: ouverte.versement.numero })}
          intro={t("versement.corriger_intro")}
          chemin={`/versements/${ouverte.versement.id}/regularisation`}
          avecId
          champs={[
            { nom: "montant", etiquette: t("versement.montant_retirer_en", { devise: don.devise }), genre: "montant", obligatoire: true },
            { nom: "motif", etiquette: t("versement.motif"), genre: "texte", obligatoire: true, maximum: 500 },
            { nom: "date_recue", etiquette: t("versement.date_correction"), genre: "date", obligatoire: true },
          ]}
          initiales={{ date_recue: aujourdhui() }}
          onEnregistre={() => saisie.reussir(t("versement.correction_faite", { numero: ouverte.versement.numero }))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Versement>
        legende={t("don.onglet_versements")}
        chemin={`/dons/${don.id}/versements`}
        vide={ecrit && !ferme(don) ? t("versement.vide_gestion") : t("versement.vide")}
        colonnes={[
          { cle: "numero", titre: t("versement.numero"), cellule: (v) => v.numero },
          { cle: "date_prevue", titre: t("versement.date_prevue"), cellule: (v) => (v.nature === "versement" ? date(v.date_prevue) : t("commun.sans_objet")) },
          {
            cle: "montant_prevu",
            titre: t("versement.montant_prevu"),
            montant: true,
            cellule: (v) => (v.nature === "versement" ? montant(v.montant_prevu) : t("commun.sans_objet")),
          },
          { cle: "date_recue", titre: t("versement.date_recue"), cellule: (v) => date(v.date_recue) },
          {
            cle: "montant_recu",
            titre: t("versement.montant_recu"),
            montant: true,
            cellule: (v) => (v.montant_recu ? montant(v.montant_recu) : t("versement.pas_recu")),
          },
          { cle: "note", titre: t("versement.note"), cellule: (v) => v.motif || v.reference || t("commun.non_renseigne") },
          { cle: "etat", titre: t("don.etat"), cellule: (v) => <EtatVersement versement={v} /> },
        ]}
        actions={
          ecrit && enCours(don)
            ? (v) =>
                v.nature === "regularisation" || v.decaissement_id ? null : v.date_recue ? (
                  <Bouton
                    variante="discret"
                    aria-label={t("versement.corriger_titre", { numero: v.numero })}
                    onClick={() => saisie.ouvrir({ genre: "correction", versement: v })}
                  >
                    {t("versement.corriger")}
                  </Bouton>
                ) : (
                  <Bouton
                    variante="discret"
                    aria-label={t("versement.reception_titre", { numero: v.numero })}
                    onClick={() => saisie.ouvrir({ genre: "reception", versement: v })}
                  >
                    {t("versement.reception")}
                  </Bouton>
                )
            : undefined
        }
      />
    </div>
  );
}
