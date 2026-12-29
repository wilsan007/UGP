import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherDate } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Assistant } from "../../shared/gabarits/Assistant";
import { Info } from "../../shared/gabarits/ChargerFiche";
import { pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Pieces } from "../documents/Pieces";
import { useChampsDemande } from "./champs";
import { Controles } from "./Controles";
import type { FicheDemande } from "./donnees";
import { bloquants, cheminDemande, estJustifiee, PIECES, useActivitesPayables } from "./donnees";
import { useSomme } from "./Etats";

/** La demande qu'on prépare : ses trois étapes, reprises là où elle en est. */
export function Brouillon({ demande, onSoumise }: { demande: FicheDemande; onSoumise: () => void }) {
  const { t } = useTranslation();
  const restent = bloquants(demande.controles).length;
  const horsPlan = demande.controles.some((c) => c.code === "ACTIVITE_PTBA" && !c.conforme);
  return (
    <Assistant
      titre={t("decaissement.preparer")}
      etapes={[
        { cle: "activite", titre: t("decaissement.etape_activite"), faite: true, contenu: <EtapeActivite demande={demande} horsPlan={horsPlan} /> },
        { cle: "paiement", titre: t("decaissement.etape_paiement"), faite: estJustifiee(demande), contenu: <EtapePaiement demande={demande} /> },
        {
          cle: "controles",
          titre: t("decaissement.etape_controles"),
          faite: false,
          contenu: (
            <div className="detail__zone">
              <Controles demande={demande} />
              {demande.accord !== "non_exige" && <Message variante="info">{t("accord.a_venir")}</Message>}
              {restent > 0 && <Message variante="attention">{t("decaissement.restent", { count: restent })}</Message>}
            </div>
          ),
          ...(restent === 0
            ? {
                action: {
                  libelle: t("decaissement.soumettre"),
                  confirmation: t("decaissement.soumettre_effet"),
                  executer: async () => {
                    await appeler(`${cheminDemande(demande.id)}/soumission`, { methode: "POST", corps: {} });
                    onSoumise();
                  },
                },
              }
            : {}),
        },
      ]}
    />
  );
}

function EtapeActivite({ demande, horsPlan }: { demande: FicheDemande; horsPlan: boolean }) {
  const { t } = useTranslation();
  const { zone, ...saisie } = useSaisie<true>();
  const { data: lignes, error } = useActivitesPayables(demande.projet_id);
  const annees = new Set(lignes?.map((l) => l.annee));
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {horsPlan && <Message variante="attention">{t("decaissement.hors_plan")}</Message>}
      {error && <Message variante="danger">{messageErreur(error, t)}</Message>}
      <dl className="detail__infos">
        <Info nom={t("ptba.projet")}>{`${demande.projet_code} — ${demande.projet_intitule}`}</Info>
        <Info nom={t("activite.intitule")}>{t("decaissement.option_activite", { numero: demande.activite_numero, intitule: demande.activite_intitule })}</Info>
        <Info nom={t("ecran.ptba")}>{t("ptba.legende", { annee: demande.ptba_annee, version: demande.ptba_version })}</Info>
        <Info nom={t("financement.don")}>{demande.don_code}</Info>
      </dl>
      {saisie.ouverte && lignes ? (
        <Formulaire
          titre={t("decaissement.changer_activite")}
          chemin={cheminDemande(demande.id)}
          methode="PATCH"
          champs={[
            {
              nom: "activite_id",
              etiquette: t("activite.intitule"),
              genre: "choix",
              obligatoire: true,
              choix: lignes.map(({ activite, annee }) => {
                const nom = t("decaissement.option_activite", { numero: activite.numero, intitule: activite.intitule });
                return { valeur: activite.id, libelle: annees.size > 1 ? `${nom} (${annee})` : nom };
              }),
            },
          ]}
          initiales={{ activite_id: lignes.some((l) => l.activite.id === demande.activite_id) ? demande.activite_id : "" }}
          onEnregistre={() => saisie.reussir(t("decaissement.activite_changee"))}
          onFermer={saisie.fermer}
        />
      ) : (
        lignes &&
        lignes.length > 0 && (
          <div>
            <Bouton variante="secondaire" onClick={() => saisie.ouvrir(true)}>
              {t("decaissement.changer_activite")}
            </Bouton>
          </div>
        )
      )}
    </div>
  );
}

function EtapePaiement({ demande }: { demande: FicheDemande }) {
  const { t, i18n } = useTranslation();
  const { zone, ...saisie } = useSaisie<true>();
  const champs = useChampsDemande(demande.devise);
  const somme = useSomme(demande);
  return (
    <div className="detail__zone">
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {saisie.ouverte ? (
          <Formulaire
            titre={t("decaissement.modifier")}
            chemin={cheminDemande(demande.id)}
            methode="PATCH"
            champs={champs}
            initiales={{
              objet: demande.objet,
              beneficiaire: demande.beneficiaire,
              montant: pourSaisie(demande.montant, i18n.language),
              date_operation: demande.date_operation,
              paiement_direct: demande.paiement_direct,
            }}
            onEnregistre={() => saisie.reussir(t("decaissement.modifiee"))}
            onFermer={saisie.fermer}
          />
        ) : (
          <>
            <dl className="detail__infos">
              <Info nom={t("decaissement.objet")}>{demande.objet}</Info>
              <Info nom={t("decaissement.beneficiaire")}>{demande.beneficiaire}</Info>
              <Info nom={t("decaissement.montant")}>{somme(demande.montant)}</Info>
              <Info nom={t("decaissement.date")}>{afficherDate(demande.date_operation, i18n.language)}</Info>
              {demande.paiement_direct && <Info nom={t("decaissement.paye_par")}>{t("decaissement.par_bailleur")}</Info>}
            </dl>
            <div>
              <Bouton variante="secondaire" onClick={() => saisie.ouvrir(true)}>
                {t("commun.modifier")}
              </Bouton>
            </div>
          </>
        )}
      </div>
      {!estJustifiee(demande) && <Message variante="info">{t("decaissement.sans_piece")}</Message>}
      <Pieces
        filtre={`decaissement=${demande.id}`}
        rattachement={{ projet_id: demande.projet_id, decaissement_id: demande.id }}
        types={PIECES}
        type="facture"
        ecrit
        vide={t("document.vide")}
      />
    </div>
  );
}
