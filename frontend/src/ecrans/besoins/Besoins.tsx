import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Squelette } from "../../shared/ui/Squelette";
import { useChiffresDomaine } from "./Chiffres";
import { useDomaines, useEcritReferentiel } from "./donnees";
import { champsDomaine } from "./champs";
import "../../shared/gabarits/detail.css";
import "../../shared/liste/liste.css";

/** Les besoins de financement par domaine, le plus gros reste à financer d'abord (le serveur trie). */
export function Besoins() {
  const { t } = useTranslation();
  const { data, error, refetch } = useDomaines();
  const { montant, couverture } = useChiffresDomaine();
  const ecrit = useEcritReferentiel();
  const { zone, ...saisie } = useSaisie<true>();
  const titres = [t("besoin.domaine"), t("besoin.besoin"), t("besoin.acquis"), t("besoin.a_financer"), t("besoin.couverture")];
  return (
    <>
      <PageEntete titre={t("ecran.besoins")}>
        <div className="actions">
          <Link to="/besoins/taux" className="detail__lien">
            {t("taux.titre")}
          </Link>
          {ecrit && <Bouton onClick={() => saisie.ouvrir(true)}>{t("besoin.nouveau_domaine")}</Bouton>}
        </div>
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {saisie.ouverte && (
          <Formulaire
            titre={t("besoin.nouveau_domaine")}
            chemin="/domaines"
            avecId
            champs={champsDomaine(t)}
            onEnregistre={(d) => saisie.reussir(t("commun.enregistre", { element: (d as { nom: string }).nom }))}
            onFermer={saisie.fermer}
          />
        )}
      </div>
      {data && data.taux_manquants.length > 0 && (
        <Message variante="attention">
          {t("besoin.taux_manquants", { devises: data.taux_manquants.join(", ") })}{" "}
          <Link to="/besoins/taux" className="detail__lien">
            {t("besoin.saisir_taux")}
          </Link>
        </Message>
      )}
      {error ? (
        <>
          <Message variante="danger">{messageErreur(error, t)}</Message>
          <div>
            <Bouton variante="secondaire" onClick={() => void refetch()}>
              {t("commun.reessayer")}
            </Bouton>
          </div>
        </>
      ) : !data ? (
        <Squelette />
      ) : data.lignes.length === 0 ? (
        <section className="card empty">
          <p role="status">{t(ecrit ? "besoin.vide_gestion" : "besoin.vide")}</p>
        </section>
      ) : (
        <section className="card">
          <div className="table-defilante">
            <table className="table stacked">
              <caption className="visually-hidden">{t("ecran.besoins")}</caption>
              <thead>
                <tr>
                  {titres.map((titre, i) => (
                    <th key={titre} scope="col" className={i > 0 ? "num" : undefined}>
                      {titre}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.lignes.map((d) => (
                  <tr key={d.id} data-testid="ligne">
                    <td data-label={titres[0]}>
                      <Link to="/besoins/$id" params={{ id: d.id }} className="detail__lien detail__lien--long">
                        {d.nom}
                      </Link>
                    </td>
                    <td data-label={titres[1]} className="num">
                      {montant(d.besoin)}
                    </td>
                    <td data-label={titres[2]} className="num">
                      {montant(d.acquis)}
                    </td>
                    <td data-label={titres[3]} className="num">
                      {montant(d.a_financer)}
                    </td>
                    <td data-label={titres[4]} className="num">
                      {couverture(d)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
