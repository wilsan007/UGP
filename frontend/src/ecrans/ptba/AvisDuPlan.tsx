import { useId } from "react";
import { useTranslation } from "react-i18next";

import { afficherDate, aujourdhui } from "../../shared/dates";
import { DepotFichier } from "../../shared/formulaire/DepotFichier";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Bouton } from "../../shared/ui/Bouton";
import { Champ } from "../../shared/ui/Champ";
import { Message } from "../../shared/ui/Message";
import { Pastille } from "../../shared/ui/Pastille";
import { useDroitsTaches } from "../suivi/donnees";
import { Preuve } from "../suivi/Preuve";
import type { AvisPtba, Ptba } from "./donnees";

const VARIANTES = { favorable: "succes", defavorable: "alerte" } as const;

/** L'adoption par le comité, puis l'avis de chaque bailleur : ce que le plan attend avant d'être approuvé. */
export function AvisDuPlan({ ptba, avis, peutSaisir }: { ptba: Ptba; avis: AvisPtba[]; peutSaisir: boolean }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const { conditions: gestion } = useDroitsTaches();
  const { zone, ...saisie } = useSaisie<AvisPtba>();
  const ouvert = saisie.ouverte;
  const adopte = avis.every((a) => a.don_id !== null || a.avis === "favorable");
  const nom = (a: AvisPtba) => (a.don_id ? t("avis.bailleur", { don: a.don_code }) : t("avis.comite"));
  // l'unité note l'adoption ; la réponse du bailleur arrive à la gestion centrale, sur un plan déjà adopté
  const note = (a: AvisPtba) => ptba.statut === "soumis" && (a.don_id ? gestion && adopte : gestion || peutSaisir);
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      <h2 className="detail__titre">{t("avis.titre")}</h2>
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {ptba.statut === "brouillon" && <p className="muted">{t("avis.apres_soumission")}</p>}
      <ul className="ptba__avis">
        {avis.map((a) => (
          <li key={a.don_id ?? "comite"} data-testid="avis">
            <strong>{nom(a)}</strong>
            <Pastille variante={a.avis ? VARIANTES[a.avis] : "neutre"}>{t(`avis.${a.avis ?? "attendu"}`)}</Pastille>
            {a.rendu_le && <span className="muted">{afficherDate(a.rendu_le, i18n.language)}</span>}
            {a.document_id && <Preuve id={a.document_id} nom={a.document_nom ?? t("tache.document")} />}
            {note(a) && (
              <Bouton variante="secondaire" aria-label={t("avis.noter_titre", { qui: nom(a) })} onClick={() => saisie.ouvrir(a)}>
                {t("avis.noter")}
              </Bouton>
            )}
            {a.motif && <span className="ptba__motif">{a.motif}</span>}
          </li>
        ))}
      </ul>
      {ouvert && (
        <DepotFichier
          key={ouvert.don_id ?? "comite"}
          titre={t("avis.noter_titre", { qui: nom(ouvert) })}
          types={[{ valeur: "ptba", libelle: t("document.type_ptba") }]}
          type="ptba"
          rattachement={{ ptba_id: ptba.id, ...(ouvert.don_id ? { avis_don: ouvert.don_id } : {}) }}
          onEnregistre={() => saisie.reussir(t("avis.note", { qui: nom(ouvert) }))}
          onFermer={saisie.fermer}
        >
          <div className="champ">
            <label className="champ__etiquette" htmlFor={`${id}-avis`}>
              {t("avis.avis")}
            </label>
            <select id={`${id}-avis`} name="avis" className="champ__saisie" defaultValue="favorable">
              {(["favorable", "defavorable"] as const).map((valeur) => (
                <option key={valeur} value={valeur}>
                  {t(`avis.${valeur}`)}
                </option>
              ))}
            </select>
          </div>
          <Champ type="date" name="rendu_le" etiquette={t("avis.rendu_le")} defaultValue={aujourdhui()} max={aujourdhui()} aria-required />
          <Champ name="motif" etiquette={t("avis.motif")} aide={t("avis.motif_aide")} maxLength={2000} />
        </DepotFichier>
      )}
    </div>
  );
}
