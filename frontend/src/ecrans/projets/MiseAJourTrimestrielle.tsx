import { Link, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherInstant } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { ChargerFiche, Info } from "../../shared/gabarits/ChargerFiche";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { comparer } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Pieces } from "../documents/Pieces";
import { useQuantites } from "../ptba/Etats";
import "../ptba/ptba.css";
import type { PageTrimestre, Trimestre } from "./donnees";
import { useDroitsProjets } from "./donnees";
import { EtatDeLaMiseAJour, usePourcent } from "./Etats";
import { SaisieTrimestre } from "./SaisieTrimestre";
import "./projets.css";

const PREUVES = ["preuve", "rapport", "pv_reception", "facture", "autre"] as const;

/** La mise à jour d'un trimestre, sur une page (plan, §10.2) : à remplir, à valider ou à relire. */
export function MiseAJourTrimestrielle() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  const { annee, trimestre } = useSearch({ strict: false }) as Trimestre;
  const chemin = `/rapports/modele?projet=${encodeURIComponent(id)}&annee=${annee}&trimestre=${trimestre}`;
  return (
    <ChargerFiche<PageTrimestre>
      key={chemin}
      chemin={chemin}
      liste="/projets"
      retour={t("projet.retour")}
      titre={t("maj.titre", { trimestre, annee })}
      relire
    >
      {(page) => <Page page={page} />}
    </ChargerFiche>
  );
}

function Page({ page }: { page: PageTrimestre }) {
  const { t, i18n } = useTranslation();
  const { saisit } = useDroitsProjets();
  const { zone, ...saisie } = useSaisie<"valider" | "rejeter">();
  // Les boutons sont en bas de page : le compte rendu, en haut, doit venir à l'écran.
  const compteRendu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (saisie.fait) compteRendu.current?.focus();
  }, [saisie.fait]);
  const ouvert = page.statut !== "soumis" && page.statut !== "valide";
  const ferme = page.projet_statut === "clos" || page.projet_statut === "annule";
  const remplit = ouvert && saisit(page) && !ferme;
  const instant = (quand: string) => afficherInstant(quand, i18n.language);
  return (
    <>
      <PageEntete titre={t("maj.titre", { trimestre: page.trimestre, annee: page.annee })} intro={page.projet_intitule}>
        {page.statut && <EtatDeLaMiseAJour etat={page.statut} />}
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        <div ref={compteRendu} tabIndex={-1} className="detail__zone">
          {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        </div>
        {page.statut === "rejete" && (
          <Message variante="attention">
            {t("maj.rejet", { motif: page.motif })} {remplit && t("maj.rejet_suite")}
          </Message>
        )}
        <section className="card" aria-label={t("maj.contexte")}>
          <dl className="detail__infos">
            <Info nom={t("ptba.projet")}>
              <Link to="/projets/$id" params={{ id: page.projet_id }} search={{ vue: "mises_a_jour" }} className="detail__lien">
                {page.projet_code}
              </Link>
            </Info>
            <Info nom={t("projet.entite")}>{page.entite_nom}</Info>
            {page.cree_par_nom && <Info nom={t("maj.preparee_par")}>{page.cree_par_nom}</Info>}
            {page.soumis_le && !ouvert && <Info nom={t("maj.envoyee_le")}>{instant(page.soumis_le)}</Info>}
            {page.decide_le && (page.statut === "valide" || page.statut === "rejete") && (
              <Info nom={t(page.statut === "valide" ? "maj.validee_le" : "maj.rejetee_le")}>
                {[instant(page.decide_le), page.decide_par_nom].filter(Boolean).join(", ")}
              </Info>
            )}
          </dl>
        </section>
      </div>
      {remplit ? (
        <SaisieTrimestre page={page} preuves={<Preuves page={page} ecrit />} onEnvoyee={() => saisie.reussir(t("maj.fait_envoi"))} />
      ) : page.id ? (
        <>
          <Lecture page={page} />
          <Preuves page={page} ecrit={false} />
          {page.statut === "soumis" && <Decision page={page} saisie={saisie} />}
        </>
      ) : (
        <section className="card empty">
          <p role="status">{t("maj.pas_remplie")}</p>
        </section>
      )}
    </>
  );
}

/** Les pièces du projet : une preuve jointe ici sert aussi aux trimestres suivants. */
function Preuves({ page, ecrit }: { page: PageTrimestre; ecrit: boolean }) {
  const { t } = useTranslation();
  return (
    <section className="card detail__zone" aria-labelledby="maj-preuves">
      <h2 id="maj-preuves" className="detail__titre">
        {t("maj.preuves")}
      </h2>
      <p className="muted">{t("maj.preuves_aide")}</p>
      <Pieces filtre={`projet=${page.projet_id}`} rattachement={{ projet_id: page.projet_id }} types={PREUVES} type="preuve" ecrit={ecrit} vide={t("document.vide")} />
    </section>
  );
}

/** Ce que dit la mise à jour, en face de ce qui était validé : le valideur voit l'écart, en mots aussi. */
function Lecture({ page }: { page: PageTrimestre }) {
  const { t } = useTranslation();
  const { pourcent } = usePourcent();
  const { nombre } = useQuantites();
  const avant = page.avant ? t("maj.avant_de", page.avant) : t("maj.avant");
  const lignes = [
    { cle: "global", nom: t("maj.global"), avant: page.avant ? page.avant.avancement_global : "0", apres: page.avancement_global, commentaire: "", hors_plan: false, faite_avant: null, faite: null },
    ...page.activites.map((a) => ({
      cle: a.cle_activite,
      nom: t("decaissement.option_activite", { numero: a.numero, intitule: a.intitule }),
      avant: a.avant,
      apres: a.realise,
      commentaire: a.commentaire,
      hors_plan: a.hors_plan,
      faite_avant: a.quantite_avant !== null ? `${nombre(a.quantite_avant)} ${a.unite}` : null,
      faite:
        a.quantite !== null && a.quantite_prevue !== null
          ? t("activite.fait_sur", { fait: nombre(a.quantite), prevu: nombre(a.quantite_prevue), unite: a.unite })
          : null,
    })),
  ];
  const sens = (a: string | null, b: string | null) =>
    a === null || b === null ? t("commun.sans_objet") : t(`maj.sens_${["baisse", "stable", "hausse"][comparer(b, a) + 1]}`);
  return (
    <section className="card detail__zone" aria-labelledby="maj-chiffres">
      <h2 id="maj-chiffres" className="detail__titre">
        {t("maj.chiffres")}
      </h2>
      {!page.avant && <p className="muted">{t("maj.premiere")}</p>}
      <div className="table-defilante">
        <table className="table stacked">
          <caption className="visually-hidden">{t("maj.chiffres")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("activite.intitule")}</th>
              <th scope="col" className="num">
                {avant}
              </th>
              <th scope="col" className="num">
                {t("maj.apres")}
              </th>
              <th scope="col">{t("maj.ecart")}</th>
              <th scope="col">{t("maj.commentaire")}</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.cle} data-testid="ligne">
                <td data-label={t("activite.intitule")}>
                  <span>
                    {l.cle === "global" ? <strong>{l.nom}</strong> : l.nom}
                    {l.hors_plan && <span className="muted"> {t("maj.hors_plan")}</span>}
                  </span>
                </td>
                <td data-label={avant} className="num">
                  <span>
                    {pourcent(l.avant)}
                    {l.faite_avant && <span className="ptba__mesure">{l.faite_avant}</span>}
                  </span>
                </td>
                <td data-label={t("maj.apres")} className="num">
                  <span>
                    <strong>{pourcent(l.apres)}</strong>
                    {l.faite && <span className="ptba__mesure">{l.faite}</span>}
                  </span>
                </td>
                <td data-label={t("maj.ecart")}>{sens(l.avant, l.apres)}</td>
                <td data-label={t("maj.commentaire")}>{l.commentaire}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page.indicateurs.length > 0 && (
        <>
          <h3 className="titre-section">{t("maj.indicateurs")}</h3>
          <ul className="maj__indicateurs">
            {page.indicateurs.map((ind) => (
              <li key={ind.indicateur_id} data-testid="indicateur">
                <strong>
                  {ind.numero}. {ind.intitule}
                </strong>{" "}
                <span>{ind.valeur === null ? t("commun.non_renseigne") : `${ind.valeur}${ind.unite ? ` ${ind.unite}` : ""}`}</span>{" "}
                <span className="muted">
                  {t("maj.indicateur_repere", {
                    depart: ind.depart,
                    cible: ind.cible ?? t("commun.sans_objet"),
                    mesure: ind.mesure ?? t("commun.sans_objet"),
                  })}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <dl className="projet__suivi">
        <Info nom={t("maj.realisations")}>
          <span className="projet__texte">{page.realisations || t("commun.non_renseigne")}</span>
        </Info>
        <Info nom={t("maj.difficultes")}>
          <span className="projet__texte">{page.difficultes || t("maj.aucune_difficulte")}</span>
        </Info>
      </dl>
    </section>
  );
}

type SaisieDecision = Omit<ReturnType<typeof useSaisie<"valider" | "rejeter">>, "zone">;

function Decision({ page, saisie }: { page: PageTrimestre; saisie: SaisieDecision }) {
  const { t } = useTranslation();
  const { valide, estMoi } = useDroitsProjets();
  const [refus, definirRefus] = useState<string | null>(null);
  const enCours = useRef(false);
  const chemin = `/rapports/${page.id}/decision`;
  if (!valide) return null;
  if (estMoi(page.cree_par)) return <Message variante="info">{t("maj.pas_soi_meme")}</Message>;
  const ouvrir = (geste: "valider" | "rejeter") => {
    definirRefus(null);
    saisie.ouvrir(geste);
  };
  async function valider() {
    if (enCours.current) return;
    enCours.current = true;
    try {
      await appeler(chemin, { methode: "POST", corps: { statut: "valide" } });
      saisie.reussir(t("maj.fait_valide"));
    } catch (erreur) {
      saisie.fermer();
      definirRefus(messageErreur(erreur, t));
    } finally {
      enCours.current = false;
    }
  }
  return (
    <section className="card detail__zone" aria-labelledby="maj-decision">
      <h2 id="maj-decision" className="detail__titre">
        {t("maj.decision")}
      </h2>
      {refus && <Message variante="danger">{refus}</Message>}
      {saisie.ouverte === "rejeter" ? (
        <Formulaire
          titre={t("maj.rejeter")}
          intro={t("maj.rejeter_effet")}
          chemin={chemin}
          fixe={{ statut: "rejete" }}
          champs={[{ nom: "motif", etiquette: t("ptba.motif"), genre: "paragraphe", obligatoire: true, maximum: 500 }]}
          onEnregistre={() => saisie.reussir(t("maj.fait_rejete"))}
          onFermer={saisie.fermer}
        />
      ) : (
        <div className="actions">
          <Bouton onClick={() => ouvrir("valider")}>{t("maj.valider")}</Bouton>
          <Bouton variante="secondaire" onClick={() => ouvrir("rejeter")}>
            {t("ptba.rejeter")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte === "valider" && (
        <Confirmation
          titre={t("maj.valider_question")}
          message={t("maj.valider_effet")}
          confirmer={t("maj.valider")}
          renoncer={t("don.renoncer")}
          danger={false}
          onConfirmer={() => void valider()}
          onRenoncer={saisie.fermer}
        />
      )}
    </section>
  );
}
