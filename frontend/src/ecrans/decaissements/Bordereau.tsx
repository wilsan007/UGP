import { Link, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate, afficherInstant, aujourdhui } from "../../shared/dates";
import { ChargerFiche } from "../../shared/gabarits/ChargerFiche";
import { Bouton } from "../../shared/ui/Bouton";
import { PageEntete } from "../../shared/ui/PageEntete";
import { usePhrase } from "./Controles";
import type { FicheDemande } from "./donnees";
import { cheminDemande } from "./donnees";
import { Contenu } from "./FicheDecaissement";
import { LigneAvis } from "./AccordBailleur";
import { etapes } from "./Signatures";
import "./decaissements.css";

/** Le bordereau imprimable (plan, lot 7) : contenu, contrôles, signataires, dates, empreinte. */
export function Bordereau() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  return (
    <ChargerFiche<FicheDemande> chemin={cheminDemande(id)} liste="/decaissements" retour={t("decaissement.retour")} titre={t("bordereau.titre")}>
      {(demande) => <Feuille demande={demande} />}
    </ChargerFiche>
  );
}

function Feuille({ demande }: { demande: FicheDemande }) {
  const { t, i18n } = useTranslation();
  const phrase = usePhrase(demande);
  const jour = afficherDate(aujourdhui(), i18n.language);
  return (
    <>
      <PageEntete titre={t("bordereau.numero", { numero: demande.numero })} intro={t("bordereau.etat", { etat: t(`decaissement.etat_${demande.statut}`), date: jour })}>
        <div className="actions sans-impression">
          <Bouton onClick={() => window.print()}>{t("bordereau.imprimer")}</Bouton>
          <Link to="/decaissements/$id" params={{ id: demande.id }} className="detail__lien">
            {t("bordereau.retour")}
          </Link>
        </div>
      </PageEntete>
      <article className="card bordereau">
        <h2 className="detail__titre">{demande.objet}</h2>
        <Contenu demande={demande} />
        <h2 className="detail__titre">{t("bordereau.controles", { date: jour })}</h2>
        <ul className="bordereau__liste">
          {demande.controles.map((c) => (
            <li key={c.code}>
              <strong>{t(c.conforme ? "controle.conforme" : c.derogation === "accordee" ? "controle.deroge" : "controle.non_conforme")}</strong> {phrase(c)}
            </li>
          ))}
        </ul>
        <h2 className="detail__titre">{t("decaissement.pieces")}</h2>
        <ul className="bordereau__liste">
          {demande.documents.map((p) => (
            <li key={p.id}>
              {p.nom} ({t(`document.type_${p.type}`)})
            </li>
          ))}
        </ul>
        {demande.accord !== "non_exige" && (
          <>
            <h2 className="detail__titre">{t("accord.titre")}</h2>
            <p>{t(`accord.etat_${demande.accord}`)}</p>
            <ul className="bordereau__liste">
              {demande.avis.map((a) => (
                <li key={a.id}>
                  <LigneAvis avis={a} />
                </li>
              ))}
            </ul>
          </>
        )}
        <h2 className="detail__titre">{t("signature.titre")}</h2>
        <div className="table-defilante" tabIndex={0} role="group" aria-label={t("signature.titre")}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t("bordereau.etape")}</th>
                <th scope="col">{t("bordereau.signataire")}</th>
                <th scope="col">{t("bordereau.decision")}</th>
                <th scope="col">{t("bordereau.date")}</th>
              </tr>
            </thead>
            <tbody>
              {etapes(demande).map(({ rang, libelle, etat, signature }) => (
                <tr key={rang}>
                  <td>{`${rang}. ${libelle}`}</td>
                  <td>{signature ? [signature.nom, signature.fonction].filter(Boolean).join(", ") : ""}</td>
                  <td>{signature ? t(signature.approuve ? "bordereau.approuve" : "ptba.etat_rejete") : t(`signature.etat_${etat}`)}</td>
                  <td>{signature && afficherInstant(signature.signe_le, i18n.language)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {demande.empreinte && (
          <>
            <h2 className="detail__titre">{t("bordereau.empreinte")}</h2>
            <p className="bordereau__empreinte">{demande.empreinte}</p>
          </>
        )}
        <p className="muted">{t("bordereau.valeur")}</p>
      </article>
    </>
  );
}
