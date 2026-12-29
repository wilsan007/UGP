import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Bouton } from "../../shared/ui/Bouton";
import { Icon } from "../../shared/ui/icons";
import { Message } from "../../shared/ui/Message";
import type { Controle, Derogation, FicheDemande } from "./donnees";
import { cheminDemande, useDroitsDemandes } from "./donnees";
import { useSomme } from "./Etats";

/** La phrase d'un contrôle : ce que la base a vérifié, avec ses chiffres. */
export function usePhrase(demande: FicheDemande) {
  const { t, i18n } = useTranslation();
  const somme = useSomme(demande);
  return ({ code, conforme, detail }: Controle): string => {
    const suite = conforme ? "oui" : "non";
    const date = (cle: string) => (detail[cle] ? afficherDate(String(detail[cle]), i18n.language) : "");
    switch (code) {
      case "PROJET_ACTIF":
        return t(`controle.${code}_${suite}`, { etat: t(`projet.etat.${detail.statut}`).toLowerCase() });
      case "CONVENTION_ACTIVE":
        return t(`controle.${code}_${suite}`, { etat: t(`don.etat.${detail.statut}`).toLowerCase() });
      case "ACTIVITE_PTBA":
        return t(`controle.${code}_${suite}`, {
          etat: t(`ptba.etat_${detail.statut_ptba}`).toLowerCase(),
          annee: detail.annee,
          operation: demande.date_operation.slice(0, 4),
        });
      case "BUDGET_ACTIVITE":
      case "ALLOCATION":
        return t(`controle.${code}_${suite}`, { reste: somme(String(detail.reste)), demande: somme(demande.montant) });
      case "FONDS_RECUS":
        if (detail.direct) return t(`controle.${code}_direct_${suite}`);
        // le reste d'un don ne se dit qu'à la centrale : il parle des autres ministères
        return detail.reste === undefined ? t(`controle.${code}_${suite}`) : t(`controle.${code}_${suite}_reste`, { reste: somme(String(detail.reste)) });
      case "PERIODE_CONVENTION":
        return t(`controle.${code}_${suite}`, { debut: date("debut"), fin: date("fin") });
      default:
        return t(`controle.${code}_${suite}`, detail);
    }
  };
}

type Geste = { genre: "demander"; controle: Controle } | { genre: "accordee" | "refusee"; derogation: Derogation };

/** Les neuf contrôles (plan, §7.2), chacun avec un signe ET des mots, et les dérogations possibles. */
export function Controles({ demande }: { demande: FicheDemande }) {
  const { t } = useTranslation();
  const phrase = usePhrase(demande);
  const somme = useSomme(demande);
  const { saisit, deroge } = useDroitsDemandes();
  const { zone, ...saisie } = useSaisie<Geste>();
  const demandable = saisit(demande) && demande.statut === "brouillon";
  const geste = saisie.ouverte;
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      <ul className="controles" aria-label={t("controle.titre")}>
        {demande.controles.map((c) => {
          // Celle du montant actuel ; après une hausse, l'ancienne ne vaut plus (plan, §7.2).
          const derogation = c.derogation
            ? demande.derogations.find((d) => d.controle === c.code &&
                d.statut === c.derogation &&
                d.beneficiaire_vise === demande.beneficiaire &&
                d.objet_vise === demande.objet &&
                (d.statut === "accordee" || d.montant_vise === demande.montant))
            : undefined;
          const ouvert = geste && (geste.genre === "demander" ? geste.controle.code : geste.derogation.controle) === c.code;
          return (
            <li key={c.code} className="controles__ligne" data-conforme={c.conforme || c.derogation === "accordee"}>
              <Icon name={c.conforme || c.derogation === "accordee" ? "check" : "close"} />
              <div className="controles__texte">
                <p>
                  <strong>{t(c.conforme ? "controle.conforme" : c.derogation === "accordee" ? "controle.deroge" : "controle.non_conforme")}</strong>{" "}
                  {phrase(c)}
                </p>
                {!c.conforme && derogation && (
                  <Detail titre={t(`derogation.etat_${derogation.statut}`, { montant: somme(derogation.montant_vise) })}>
                    {t("derogation.motif_de", { motif: derogation.motif })}
                    {derogation.motif_decision && ` ${t("derogation.decision_de", { motif: derogation.motif_decision })}`}
                  </Detail>
                )}
                {!ouvert && demandable && !c.conforme && c.derogeable && !c.derogation && (
                  <div>
                    <Bouton variante="secondaire" aria-label={t("derogation.demander_nom", { controle: t(`controle.${c.code}`) })} onClick={() => saisie.ouvrir({ genre: "demander", controle: c })}>
                      {t("derogation.demander")}
                    </Bouton>
                  </div>
                )}
                {!ouvert && !c.conforme && derogation && deroge(demande, derogation) && (
                  <div className="actions">
                    <Bouton onClick={() => saisie.ouvrir({ genre: "accordee", derogation })}>{t("derogation.accorder")}</Bouton>
                    <Bouton variante="secondaire" onClick={() => saisie.ouvrir({ genre: "refusee", derogation })}>
                      {t("derogation.refuser")}
                    </Bouton>
                  </div>
                )}
                {ouvert && geste.genre === "demander" && (
                  <Formulaire
                    titre={t("derogation.demander")}
                    intro={t("derogation.intro", { montant: somme(demande.montant) })}
                    chemin={`${cheminDemande(demande.id)}/derogations`}
                    avecId
                    fixe={{ controle: c.code }}
                    champs={[{ nom: "motif", etiquette: t("derogation.motif"), genre: "paragraphe", obligatoire: true, maximum: 500 }]}
                    onEnregistre={() => saisie.reussir(t("derogation.demandee"))}
                    onFermer={saisie.fermer}
                  />
                )}
                {ouvert && geste.genre !== "demander" && (
                  <Formulaire
                    key={geste.genre}
                    titre={t(`derogation.titre_${geste.genre}`)}
                    intro={t("derogation.intro", { montant: somme(geste.derogation.montant_vise) })}
                    chemin={`/derogations/${geste.derogation.id}/decision`}
                    fixe={{ statut: geste.genre }}
                    champs={[{ nom: "motif_decision", etiquette: t("derogation.motif_decision"), genre: "paragraphe", obligatoire: true, maximum: 500 }]}
                    onEnregistre={() => saisie.reussir(t(`derogation.fait_${geste.genre}`))}
                    onFermer={saisie.fermer}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Detail({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <p className="controles__derogation">
      <strong>{titre}</strong> {children}
    </p>
  );
}
