import { Link, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { afficherDate, afficherInstant } from "../../shared/dates";
import { DepotFichier } from "../../shared/formulaire/DepotFichier";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { ChargerFiche, Info } from "../../shared/gabarits/ChargerFiche";
import { Historique } from "../../shared/historique/Historique";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Squelette } from "../../shared/ui/Squelette";
import { CHEZ } from "../dossiers/donnees";
import type { Echange, Tache } from "./donnees";
import { fermee, useDroitsTaches, useEchanges } from "./donnees";
import { ActionsDeLaTache } from "./ActionsDeLaTache";
import { EtatDeLaTache } from "./EtatDeLaTache";
import { Preuve } from "./Preuve";
import { SaisieTache } from "./SaisieTache";
import "../../shared/gabarits/detail.css";
import "../dossiers/dossiers.css";
import "./suivi.css";

const TYPES = ["preuve", "pv_reception", "facture", "rapport", "convention", "texte_officiel", "autre"] as const;
type Geste = "terminer" | "echange" | "renvoyee" | "annulee" | "modifier" | "action";

export function FicheTache() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  return (
    <ChargerFiche<Tache> chemin={`/taches/${encodeURIComponent(id)}`} liste="/projets" vue="suivi" retour={t("tache.retour")} titre={t("tache.fiche")}>
      {(tache) => <Fiche key={tache.id} tache={tache} />}
    </ChargerFiche>
  );
}

function Fiche({ tache }: { tache: Tache }) {
  const { t, i18n } = useTranslation();
  const droits = useDroitsTaches();
  const { zone, ...saisie } = useSaisie<Geste>();
  const ouverte = !fermee(tache);
  const suit = ouverte && droits.suit(tache.entite_id);
  const piece = tache.piece_attendue || t("tache.document");
  const gestes: Geste[] = [
    ...(ouverte && droits.depose(tache) ? (["terminer"] as const) : []),
    ...(suit ? (["echange"] as const) : []),
    ...(ouverte && droits.annule(tache) ? (["annulee"] as const) : []),
    // une condition de l'accord ne se retouche que par la centrale
    ...(suit && (!tache.condition || !tache.dossier_id || droits.conditions) ? (["modifier"] as const) : []),
    ...(tache.statut === "faite" && droits.renvoie(tache.entite_id) ? (["renvoyee"] as const) : []),
  ];
  const geste = saisie.ouverte;
  return (
    <>
      <PageEntete titre={tache.intitule} intro={t("don.sous_titre", { code: tache.rattachement, donateur: tache.entite_nom })}>
        <EtatDeLaTache tache={tache} />
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {gestes.length > 0 && (
          <div className="actions">
            {gestes.map((g) => (
              <Bouton key={g} variante={g === "terminer" ? "primaire" : "secondaire"} onClick={() => saisie.ouvrir(g)}>
                {t(`tache.geste_${g}`)}
              </Bouton>
            ))}
          </div>
        )}
        {geste === "terminer" && (
          <DepotFichier
            titre={t("tache.deposer", { piece })}
            types={TYPES.map((valeur) => ({ valeur, libelle: t(`document.type_${valeur}`) }))}
            type="preuve"
            rattachement={{ tache_id: tache.id, terminer: "1" }} // déposé ET fait, en une seule opération du serveur
            onEnregistre={() => saisie.reussir(t("tache.fait_terminer"))}
            onFermer={saisie.fermer}
          />
        )}
        {geste === "modifier" && <SaisieTache tache={tache} onFermer={saisie.fermer} onEnregistre={() => saisie.reussir(t("tache.modifiee"))} />}
        {(geste === "echange" || geste === "renvoyee" || geste === "annulee") && (
          <Formulaire
            key={geste}
            titre={t(`tache.geste_${geste}`)}
            chemin={`/taches/${tache.id}/evenements`}
            avecId
            fixe={{ genre: geste }}
            champs={[
              ...(geste === "annulee"
                ? []
                : [
                    {
                      nom: "chez",
                      etiquette: t("tache.chez_ensuite"),
                      genre: "choix" as const,
                      obligatoire: true,
                      choix: CHEZ.map((valeur) => ({ valeur, libelle: t(`dossier.chez_${valeur}`) })),
                    },
                  ]),
              { nom: "note", etiquette: t(geste === "echange" ? "tache.note" : "versement.motif"), genre: "paragraphe", obligatoire: true, maximum: 2000 },
            ]}
            initiales={geste === "annulee" ? {} : { chez: geste === "renvoyee" ? (tache.dossier_id ? "centrale" : "ministere") : tache.chez }}
            onEnregistre={() => saisie.reussir(t("tache.note_faite"))}
            onFermer={saisie.fermer}
          />
        )}
      </div>
      <section className="card" aria-label={t("tache.infos")}>
        <dl className="detail__infos">
          <Info nom={t("tache.preuve")}>
            {tache.document_id ? <Preuve id={tache.document_id} nom={tache.document_nom ?? t("tache.document")} /> : t("tache.a_deposer", { piece })}
          </Info>
          <Info nom={t("tache.echeance")}>{afficherDate(tache.echeance, i18n.language)}</Info>
          <Info nom={t("tache.responsable")}>{tache.responsable}</Info>
          {ouverte && <Info nom={t("dossier.chez")}>{t(`dossier.chez_${tache.chez}`)}</Info>}
          <Info nom={t("tache.rattachement")}>
            {tache.projet_id ? (
              <Link to="/projets/$id" params={{ id: tache.projet_id }} search={{ vue: "suivi" }} className="detail__lien">
                {tache.rattachement}
              </Link>
            ) : (
              <Link to="/dons/dossiers/$id" params={{ id: tache.dossier_id! }} search={{ vue: "suivi" }} className="detail__lien">
                {tache.rattachement}
              </Link>
            )}
          </Info>
          {tache.activite && <Info nom={t("tache.activite")}>{tache.activite}</Info>}
        </dl>
        {ouverte && <p className="muted">{t("tache.regle")}</p>}
      </section>
      <section className="card" aria-labelledby="tache-actions">
        <h2 id="tache-actions" className="detail__titre">
          {t("tache.actions")}
        </h2>
        <ActionsDeLaTache tache={tache} ecrit={suit} retirable />
        {ouverte && suit && (
          <div className="actions">
            <Bouton variante="secondaire" aria-expanded={geste === "action"} onClick={() => saisie.ouvrir("action")}>
              {t("tache.action_nouvelle")}
            </Bouton>
          </div>
        )}
        {geste === "action" && (
          <Formulaire
            titre={t("tache.action_nouvelle")}
            chemin={`/taches/${tache.id}/actions`}
            avecId
            champs={[
              { nom: "intitule", etiquette: t("tache.action_intitule"), genre: "texte", obligatoire: true, maximum: 200 },
              { nom: "poids", etiquette: t("tache.action_poids_champ"), genre: "entier", aide: t("tache.action_poids_aide") },
            ]}
            onEnregistre={() => saisie.reussir(t("tache.action_ajoutee"))}
            onFermer={saisie.fermer}
          />
        )}
      </section>
      <section className="card" aria-labelledby="tache-echanges">
        <h2 id="tache-echanges" className="detail__titre">
          {t("tache.echanges")}
        </h2>
        <Echanges id={tache.id} />
      </section>
      <section className="card" aria-labelledby="tache-historique">
        <h2 id="tache-historique" className="detail__titre">
          {t("tache.historique")}
        </h2>
        <Historique chemin={`/taches/${tache.id}/historique`} vide={t("tache.historique_vide")} />
      </section>
    </>
  );
}

/** Les échanges, le plus récent d'abord ; chaque document déposé reste téléchargeable, même renvoyé. */
function Echanges({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const { data, error } = useEchanges(id);
  if (error) return <Message variante="danger">{messageErreur(error, t)}</Message>;
  if (!data) return <Squelette />;
  if (data.lignes.length === 0) return <p className="muted">{t("tache.echanges_vide")}</p>;
  const suite = (e: Echange) => (e.genre === "echange" || e.genre === "renvoyee" ? ` · ${t("tache.ensuite", { chez: t(`dossier.chez_${e.chez}`) })}` : "");
  return (
    <ol className="historique">
      {data.lignes.map((e) => (
        <li key={e.id} data-testid="echange">
          <strong>{t(`tache.evenement_${e.genre}`)}</strong>
          <span className="muted">
            {afficherInstant(e.cree_le, i18n.language)} · {e.par_nom}
            {suite(e)}
          </span>
          {e.note && <span className="historique__note">{e.note}</span>}
          {e.document_id && <Preuve id={e.document_id} nom={e.document_nom ?? t("tache.document")} />}
        </li>
      ))}
    </ol>
  );
}
