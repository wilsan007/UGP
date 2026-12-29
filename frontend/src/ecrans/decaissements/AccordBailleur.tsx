import { useTranslation } from "react-i18next";

import { afficherDate, aujourdhui } from "../../shared/dates";
import { DepotFichier } from "../../shared/formulaire/DepotFichier";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Pastille } from "../../shared/ui/Pastille";
import { Preuve } from "../suivi/Preuve";
import type { Avis, FicheDemande } from "./donnees";
import { attendLeBailleur, cheminDemande, useDroitsDemandes } from "./donnees";

const VARIANTES = { non_exige: "neutre", a_demander: "attention", demande: "accent", obtenu: "succes", refuse: "alerte" } as const;

/** Une demande d'accord en une phrase : demandée quand, répondue quand, sous quelle référence. */
export function LigneAvis({ avis }: { avis: Avis }) {
  const { t, i18n } = useTranslation();
  const date = (iso: string) => afficherDate(iso, i18n.language);
  return (
    <>
      {t("accord.demande_le", { date: date(avis.demande_le) })}{" "}
      {avis.repondu_le ? t(`accord.reponse_${avis.statut}`, { date: date(avis.repondu_le) }) : t("accord.sans_reponse")}
      {avis.reference && ` ${t("accord.reference_de", { reference: avis.reference })}`}
      {avis.motif && ` ${t("ptba.bandeau_motif", { motif: avis.motif })}`}
    </>
  );
}

/** L'accord du bailleur : demandé après la signature du ministère, exigé avant celle de la centrale et le paiement. */
export function AccordBailleur({ demande }: { demande: FicheDemande }) {
  const { t } = useTranslation();
  const { gestion } = useDroitsDemandes();
  const { zone, ...saisie } = useSaisie<"demander" | "obtenu" | "refuse">();
  if (demande.accord === "non_exige" && demande.avis.length === 0) return null;
  const attendu = attendLeBailleur(demande);
  const ouvert = demande.avis.find((a) => a.statut === "demande");
  const geste = saisie.ouverte;
  return (
    <section className="card" aria-labelledby="accord-titre">
      <h2 id="accord-titre" className="detail__titre">
        {t("accord.titre")} <Pastille variante={VARIANTES[demande.accord]}>{t(`accord.etat_${demande.accord}`)}</Pastille>
      </h2>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        <p className="muted">{t("accord.regle")}</p>
        {demande.avis.length > 0 && (
          <ul className="decaissement__pieces">
            {demande.avis.map((a) => (
              <li key={a.id}>
                <span>
                  <LigneAvis avis={a} />
                </span>
                {a.document_id && <Preuve id={a.document_id} nom={a.document_nom ?? t("document.type_non_objection")} />}
              </li>
            ))}
          </ul>
        )}
        {gestion && attendu && !geste && (
          <div className="actions">
            {ouvert ? (
              <>
                <Bouton onClick={() => saisie.ouvrir("obtenu")}>{t("accord.geste_obtenu")}</Bouton>
                <Bouton variante="secondaire" onClick={() => saisie.ouvrir("refuse")}>
                  {t("accord.geste_refuse")}
                </Bouton>
              </>
            ) : (
              <Bouton onClick={() => saisie.ouvrir("demander")}>{t(demande.accord === "refuse" ? "accord.redemander" : "accord.demander")}</Bouton>
            )}
          </div>
        )}
        {geste === "demander" && (
          <Formulaire
            titre={t("accord.demander")}
            intro={t("accord.demander_intro")}
            chemin={`${cheminDemande(demande.id)}/avis`}
            avecId
            champs={[{ nom: "demande_le", etiquette: t("accord.envoye_le"), genre: "date", obligatoire: true }]}
            initiales={{ demande_le: aujourdhui() }}
            onEnregistre={() => saisie.reussir(t("accord.fait_demander"))}
            onFermer={saisie.fermer}
          />
        )}
        {ouvert && (geste === "obtenu" || geste === "refuse") && (
          <DepotFichier
            key={geste}
            titre={t(`accord.geste_${geste}`)}
            types={[{ valeur: "non_objection", libelle: t("document.type_non_objection") }]}
            type="non_objection"
            rattachement={{ avis_id: ouvert.id, reponse: geste }} // la réponse ET sa lettre, en une seule opération du serveur
            champs={[
              { nom: "repondu_le", etiquette: t("accord.repondu_le"), genre: "date", obligatoire: true, initiale: aujourdhui() },
              { nom: "reference", etiquette: t("accord.reference"), genre: "texte", maximum: 100 },
              ...(geste === "refuse" ? [{ nom: "motif", etiquette: t("accord.motif"), genre: "texte" as const, obligatoire: true, maximum: 500 }] : []),
            ]}
            onEnregistre={() => saisie.reussir(t(`accord.fait_${geste}`))}
            onFermer={saisie.fermer}
          />
        )}
      </div>
    </section>
  );
}
