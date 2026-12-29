import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { telechargerFichier } from "../../shared/api/telecharger";
import { afficherDate, afficherInstant, aujourdhui } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { ChargerFiche, Info } from "../../shared/gabarits/ChargerFiche";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { AccordBailleur } from "./AccordBailleur";
import { Brouillon } from "./Brouillon";
import { Controles } from "./Controles";
import type { FicheDemande } from "./donnees";
import { attendLeBailleur, cheminDemande, useDroitsDemandes } from "./donnees";
import { EtatDeLaDemande, useSomme } from "./Etats";
import { Signatures } from "./Signatures";
import "./decaissements.css";

export function FicheDecaissement() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  return (
    <ChargerFiche<FicheDemande> chemin={cheminDemande(id)} liste="/decaissements" retour={t("decaissement.retour")} titre={t("decaissement.fiche")}>
      {(demande) => <Fiche key={demande.id} demande={demande} />}
    </ChargerFiche>
  );
}

function Fiche({ demande }: { demande: FicheDemande }) {
  const { t } = useTranslation();
  const droits = useDroitsDemandes();
  const { zone, ...saisie } = useSaisie<"payer" | "annuler">();
  const [refus, definirRefus] = useState<string | null>(null);
  const [soumise, definirSoumise] = useState(false);
  const occupe = useRef(false);
  const brouillon = demande.statut === "brouillon";
  const prepare = brouillon && droits.saisit(demande);
  const chemin = cheminDemande(demande.id);

  // Les étapes de préparation ont disparu : le curseur vient au compte rendu, en tête de page.
  const compteRendu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (soumise && !prepare) compteRendu.current?.focus();
  }, [soumise, prepare]);

  const ouvrir = (geste: "payer" | "annuler") => {
    definirRefus(null);
    definirSoumise(false);
    saisie.ouvrir(geste);
  };
  async function abandonner() {
    if (occupe.current) return;
    occupe.current = true;
    try {
      await appeler(`${chemin}/annulation`, { methode: "POST", corps: {} });
      saisie.reussir(t("decaissement.annulee"));
    } catch (erreur) {
      saisie.fermer();
      definirRefus(messageErreur(erreur, t));
    } finally {
      occupe.current = false;
    }
  }
  return (
    <>
      <PageEntete titre={demande.numero} intro={demande.objet}>
        <EtatDeLaDemande etat={demande.statut} />
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        <div ref={compteRendu} tabIndex={-1} className="detail__zone">
          {soumise && !prepare && <Message variante="succes">{t("decaissement.soumise", { etape: demande.etape })}</Message>}
        </div>
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {refus && <Message variante="danger">{refus}</Message>}
        {demande.a_signer && !attendLeBailleur(demande) && (
          <Message variante="info">
            {t("signature.attendue")}{" "}
            <a href="#signatures" className="decaissement__ancre">
              {t("signature.aller")}
            </a>
          </Message>
        )}
        <div className="actions">
          {droits.paie(demande) && <Bouton onClick={() => ouvrir("payer")}>{t("decaissement.payer")}</Bouton>}
          {!brouillon && (
            <Link to="/decaissements/$id/bordereau" params={{ id: demande.id }} className="detail__lien">
              {t("bordereau.voir")}
            </Link>
          )}
          {droits.annule(demande) && (
            <Bouton variante="discret" onClick={() => ouvrir("annuler")}>
              {t(demande.statut === "paye" ? "decaissement.annuler_paiement" : "decaissement.annuler")}
            </Bouton>
          )}
        </div>
        {saisie.ouverte === "payer" && (
          <Formulaire
            titre={t("decaissement.payer")}
            intro={t(demande.paiement_direct ? "decaissement.payer_direct_intro" : "decaissement.payer_intro")}
            chemin={`${chemin}/paiement`}
            champs={[
              { nom: "reference_paiement", etiquette: t("decaissement.reference"), genre: "texte", obligatoire: true, maximum: 100, aide: t("decaissement.reference_aide") },
              { nom: "paye_le", etiquette: t("decaissement.paye_le"), genre: "date", obligatoire: true },
            ]}
            initiales={{ paye_le: aujourdhui() }}
            onEnregistre={() => saisie.reussir(t("decaissement.payee"))}
            onFermer={saisie.fermer}
          />
        )}
        {saisie.ouverte === "annuler" &&
          (brouillon ? (
            <Confirmation
              titre={t("decaissement.annuler_question")}
              message={t("decaissement.annuler_effet")}
              confirmer={t("decaissement.annuler")}
              renoncer={t("don.renoncer")}
              onConfirmer={() => void abandonner()}
              onRenoncer={saisie.fermer}
            />
          ) : (
            <Formulaire
              titre={t(demande.statut === "paye" ? "decaissement.annuler_paiement" : "decaissement.annuler")}
              intro={t(demande.statut === "paye" ? (demande.paiement_direct ? "decaissement.annuler_direct_effet" : "decaissement.annuler_paiement_effet") : "decaissement.annuler_effet")}
              chemin={`${chemin}/annulation`}
              champs={[{ nom: "motif", etiquette: t("decaissement.motif_annulation"), genre: "paragraphe", obligatoire: true, maximum: 500 }]}
              onEnregistre={() => saisie.reussir(t("decaissement.annulee"))}
              onFermer={saisie.fermer}
            />
          ))}
      </div>
      {prepare ? <Brouillon demande={demande} onSoumise={() => definirSoumise(true)} /> : <Lecture demande={demande} />}
    </>
  );
}

/** La demande telle que la lit un signataire : le contenu et les pièces d'abord, les cases à cocher en dernier. */
function Lecture({ demande }: { demande: FicheDemande }) {
  const { t } = useTranslation();
  return (
    <>
      <section className="card" aria-label={t("decaissement.contenu")}>
        <Contenu demande={demande} />
      </section>
      <section className="card">
        <h2 className="detail__titre">{t("decaissement.pieces")}</h2>
        <PiecesJointes demande={demande} />
      </section>
      <section className="card">
        <h2 className="detail__titre">{t("controle.titre")}</h2>
        {demande.statut !== "brouillon" && <p className="muted">{t("controle.a_ce_jour")}</p>}
        <Controles demande={demande} />
      </section>
      <AccordBailleur demande={demande} />
      <Signatures demande={demande} />
      <section className="card">
        <h2 className="detail__titre">{t("historique.titre")}</h2>
        <Historique demande={demande} />
      </section>
    </>
  );
}

export function Contenu({ demande }: { demande: FicheDemande }) {
  const { t, i18n } = useTranslation();
  const somme = useSomme(demande);
  return (
    <dl className="detail__infos">
      <Info nom={t("decaissement.montant")}>
        <strong>{somme(demande.montant)}</strong>
      </Info>
      <Info nom={t("decaissement.beneficiaire")}>
        <strong>{demande.beneficiaire}</strong>
      </Info>
      {demande.paiement_direct && <Info nom={t("decaissement.paye_par")}>{t("decaissement.par_bailleur")}</Info>}
      <Info nom={t("decaissement.date")}>{afficherDate(demande.date_operation, i18n.language)}</Info>
      <Info nom={t("ptba.projet")}>
        <Link to="/projets/$id" params={{ id: demande.projet_id }} className="detail__lien detail__lien--long">
          {demande.projet_code} — {demande.projet_intitule}
        </Link>
      </Info>
      <Info nom={t("projet.entite")}>{demande.entite_nom}</Info>
      <Info nom={t("activite.intitule")}>
        <Link to="/ptba" search={{ projet: demande.projet_id, annee: demande.ptba_annee, version: demande.ptba_version }} className="detail__lien detail__lien--long">
          {t("decaissement.option_activite", { numero: demande.activite_numero, intitule: demande.activite_intitule })}
        </Link>
      </Info>
      <Info nom={t("financement.don")}>
        <Link to="/dons/$id" params={{ id: demande.don_id }} className="detail__lien">
          {demande.don_code}
        </Link>
      </Info>
      {demande.paye_le && (
        <Info nom={t("decaissement.paye_le")}>
          {t("decaissement.paye_detail", { date: afficherDate(demande.paye_le, i18n.language), reference: demande.reference_paiement })}
        </Info>
      )}
      {demande.motif_annulation && <Info nom={t("decaissement.motif_annulation")}>{demande.motif_annulation}</Info>}
    </dl>
  );
}

function PiecesJointes({ demande }: { demande: FicheDemande }) {
  const { t } = useTranslation();
  const [refus, definirRefus] = useState<string | null>(null);
  async function telecharger(id: string, nom: string) {
    definirRefus(null);
    try {
      await telechargerFichier(`/documents/${id}`, nom);
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    }
  }
  if (demande.documents.length === 0) return <p className="muted">{t("document.vide")}</p>;
  return (
    <>
      {refus && <Message variante="danger">{refus}</Message>}
      <ul className="decaissement__pieces">
        {demande.documents.map((p) => (
          <li key={p.id}>
            <span>
              {p.nom} <span className="muted">{t(`document.type_${p.type}`)}</span>
            </span>
            <Bouton variante="discret" aria-label={t("document.telecharger_nom", { nom: p.nom })} onClick={() => void telecharger(p.id, p.nom)}>
              {t("document.telecharger")}
            </Bouton>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Ce qui s'est passé, dans l'ordre. */
function Historique({ demande }: { demande: FicheDemande }) {
  const { t, i18n } = useTranslation();
  const instant = (quand: string) => afficherInstant(quand, i18n.language);
  const decidees = demande.derogations.filter((d) => d.decide_le).sort((a, b) => (a.decide_le ?? "").localeCompare(b.decide_le ?? ""));
  const duMinistere = (rang: number) => demande.etapes.find((e) => e.rang === rang)?.cote === "entite";
  const signature = (s: FicheDemande["signatures"][number]) => ({
    quand: instant(s.signe_le),
    texte: t(s.approuve ? "historique.signee" : "historique.rejetee", { nom: s.nom }),
  });
  const faits: { quand: string; texte: string }[] = [
    { quand: instant(demande.cree_le), texte: demande.cree_par_nom ? t("historique.creee_par", { nom: demande.cree_par_nom }) : t("historique.creee") },
    ...decidees.map((d) => ({ quand: instant(d.decide_le ?? ""), texte: t(`historique.derogation_${d.statut}`, { controle: t(`controle.${d.controle}`) }) })),
    ...(demande.soumis_le ? [{ quand: instant(demande.soumis_le), texte: t("historique.soumise") }] : []),
    // le bailleur répond entre la signature du ministère et celle de la centrale
    ...demande.signatures.filter((s) => duMinistere(s.rang)).map(signature),
    ...demande.avis.flatMap((a) => [
      { quand: afficherDate(a.demande_le, i18n.language), texte: t("historique.accord_demande") },
      ...(a.repondu_le ? [{ quand: afficherDate(a.repondu_le, i18n.language), texte: t(`historique.accord_${a.statut}`) }] : []),
    ]),
    ...demande.signatures.filter((s) => !duMinistere(s.rang)).map(signature),
    ...(demande.paye_le ? [{ quand: afficherDate(demande.paye_le, i18n.language), texte: t("historique.payee", { reference: demande.reference_paiement }) }] : []),
    ...(demande.statut === "annule" ? [{ quand: "", texte: t("historique.annulee") }] : []),
  ];
  return (
    <ol className="historique">
      {faits.map(({ quand, texte }) => (
        <li key={`${quand} ${texte}`}>
          <span className="historique__quand">{quand}</span>
          <span>{texte}</span>
        </li>
      ))}
    </ol>
  );
}
