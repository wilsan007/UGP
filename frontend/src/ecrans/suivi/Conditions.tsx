import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import type { Moment, Tache } from "./donnees";
import { EtatDeLaTache } from "./EtatDeLaTache";
import { Preuve } from "./Preuve";
import { SaisieTache } from "./SaisieTache";
import "../../shared/gabarits/detail.css";

/** Les conditions d'un accord, ou les préalables d'un projet : ce que chacune bloque, et son document. */
export function Conditions({ projet, dossier, moments, vide }: { projet?: string; dossier?: string; moments: readonly Moment[]; vide: string }) {
  const { t, i18n } = useTranslation();
  const { zone, ...saisie } = useSaisie<true>();
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {moments.length > 0 && (
        <div className="actions">
          <Bouton variante="secondaire" aria-expanded={saisie.ouverte !== null} onClick={() => saisie.ouvrir(true)}>
            {t("condition.nouvelle")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && (
        <SaisieTache
          projet={projet}
          dossier={dossier}
          moments={moments}
          onFermer={saisie.fermer}
          onEnregistre={(x) => saisie.reussir(t("condition.ajoutee", { intitule: x.intitule }))}
        />
      )}
      <Tableau<Tache>
        legende={t("condition.titre")}
        chemin={`/taches?${projet ? `projet=${projet}` : `dossier=${dossier}`}&conditions=1`}
        vide={vide}
        colonnes={[
          {
            cle: "intitule",
            titre: t("condition.intitule"),
            cellule: (x) => (
              <Link to="/projets/suivi/$id" params={{ id: x.id }} className="detail__lien detail__lien--long">
                {x.intitule}
              </Link>
            ),
          },
          { cle: "moment", titre: t("condition.moment"), cellule: (x) => (x.condition ? t(`condition.moment_${x.condition}`) : "") },
          { cle: "responsable", titre: t("tache.responsable"), cellule: (x) => x.responsable },
          { cle: "echeance", titre: t("tache.echeance"), cellule: (x) => afficherDate(x.echeance, i18n.language) },
          { cle: "etat", titre: t("tache.etat"), cellule: (x) => <EtatDeLaTache tache={x} /> },
          {
            cle: "preuve",
            titre: t("tache.preuve"),
            cellule: (x) =>
              x.document_id ? (
                <Preuve id={x.document_id} nom={x.document_nom ?? t("tache.document")} />
              ) : (
                <span className="muted">
                  {x.statut === "annulee" ? t("commun.sans_objet") : t("tache.a_deposer", { piece: x.piece_attendue || t("tache.document") })}
                </span>
              ),
          },
        ]}
      />
    </div>
  );
}
