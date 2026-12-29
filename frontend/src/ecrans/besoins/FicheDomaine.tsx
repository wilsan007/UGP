import { Link, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { dejaChoisi } from "../../shared/formulaire/dejaChoisi";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Info } from "../../shared/gabarits/ChargerFiche";
import { Tableau } from "../../shared/liste/Tableau";
import { pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Pastille } from "../../shared/ui/Pastille";
import { Squelette } from "../../shared/ui/Squelette";
import { useDevises } from "../dons/donnees";
import type { Projet } from "../projets/donnees";
import { EtatDuProjet } from "../projets/Etats";
import { champsBesoin, champsDomaine } from "./champs";
import { useChiffresDomaine } from "./Chiffres";
import type { Besoin, Domaine } from "./donnees";
import { useDomaines, useEcritReferentiel } from "./donnees";
import "../../shared/gabarits/detail.css";

/** Un domaine : ses chiffres, les besoins qui les composent et les projets qui les couvrent. */
export function FicheDomaine() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  const { data, error } = useDomaines();
  const domaine = data?.lignes.find((d) => d.id === id);
  return (
    <>
      <Link to="/besoins" activeOptions={{ exact: true }} className="detail__retour">
        {t("besoin.retour")}
      </Link>
      {domaine ? (
        <Fiche domaine={domaine} />
      ) : (
        <>
          <PageEntete titre={t("besoin.domaine")} />
          {error ? <Message variante="danger">{messageErreur(error, t)}</Message> : data ? <Message variante="danger">{t("besoin.introuvable")}</Message> : <Squelette />}
        </>
      )}
    </>
  );
}

function Fiche({ domaine }: { domaine: Domaine }) {
  const { t, i18n } = useTranslation();
  const { reference, decimales } = useDevises();
  const { montant, couverture } = useChiffresDomaine();
  const ecrit = useEcritReferentiel();
  const { zone, ...saisie } = useSaisie<{ domaine: true } | { besoin: Besoin | null }>();
  const ouverte = saisie.ouverte;
  const besoin = ouverte && "besoin" in ouverte ? ouverte.besoin : null;
  const argent = (valeur: string) => <Montant valeur={valeur} decimales={decimales(reference)} devise={reference} />;
  const fini = (element: string) => saisie.reussir(t("commun.enregistre", { element }));
  return (
    <>
      <PageEntete titre={domaine.nom} intro={domaine.code}>
        {ecrit && (
          <div className="actions">
            <Bouton onClick={() => saisie.ouvrir({ besoin: null })}>{t("besoin.nouveau")}</Bouton>
            <Bouton variante="secondaire" onClick={() => saisie.ouvrir({ domaine: true })}>
              {t("besoin.renommer")}
            </Bouton>
          </div>
        )}
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {ouverte && "domaine" in ouverte && (
          <Formulaire
            titre={t("besoin.renommer")}
            chemin={`/domaines/${domaine.id}`}
            methode="PATCH"
            champs={champsDomaine(t)}
            initiales={{ code: domaine.code, nom: domaine.nom }}
            onEnregistre={(d) => fini((d as { nom: string }).nom)}
            onFermer={saisie.fermer}
          />
        )}
        {ouverte && "besoin" in ouverte && (
          <Formulaire
            key={besoin?.id ?? "nouveau"}
            titre={besoin ? t("besoin.modifier", { nom: besoin.intitule }) : t("besoin.nouveau")}
            chemin={besoin ? `/besoins/${besoin.id}` : "/besoins"}
            methode={besoin ? "PATCH" : "POST"}
            avecId={!besoin}
            {...(besoin ? {} : { fixe: { domaine_id: domaine.id } })}
            champs={champsBesoin(t, reference, !!besoin)}
            initiales={
              besoin
                ? {
                    intitule: besoin.intitule,
                    ...(besoin.entite_id && besoin.entite_nom
                      ? { entite_id: dejaChoisi(besoin.entite_id, besoin.entite_nom) }
                      : {}),
                    montant: pourSaisie(besoin.montant, i18n.language),
                    annee_debut: String(besoin.annee_debut),
                    annee_fin: String(besoin.annee_fin),
                    source: besoin.source,
                    actif: besoin.actif,
                  }
                : {}
            }
            onEnregistre={(d) => fini((d as Besoin).intitule)}
            onFermer={saisie.fermer}
          />
        )}
      </div>
      <section className="card">
        <dl className="detail__infos">
          <Info nom={t("besoin.besoin")}>{montant(domaine.besoin)}</Info>
          <Info nom={t("besoin.acquis")}>{montant(domaine.acquis)}</Info>
          <Info nom={t("besoin.a_financer")}>{montant(domaine.a_financer)}</Info>
          <Info nom={t("besoin.couverture")}>{couverture(domaine)}</Info>
        </dl>
      </section>
      <section className="card detail__zone" aria-labelledby="domaine-besoins">
        <h2 id="domaine-besoins" className="detail__titre">
          {t("besoin.besoins")}
        </h2>
        <Tableau<Besoin>
          legende={t("besoin.besoins")}
          chemin={`/besoins?domaine=${domaine.id}`}
          vide={t("besoin.aucun_besoin")}
          colonnes={[
            { cle: "intitule", titre: t("besoin.intitule"), cellule: (b) => b.intitule },
            { cle: "entite", titre: t("besoin.ministere"), cellule: (b) => b.entite_nom ?? t("besoin.national") },
            { cle: "periode", titre: t("besoin.periode"), cellule: (b) => `${b.annee_debut}–${b.annee_fin}` },
            { cle: "source", titre: t("besoin.source"), cellule: (b) => b.source },
            { cle: "montant", titre: t("besoin.besoin"), montant: true, cellule: (b) => argent(b.montant) },
            { cle: "actif", titre: t("don.etat"), cellule: (b) => <Pastille>{t(b.actif ? "besoin.compte" : "besoin.retire")}</Pastille> },
          ]}
          actions={
            ecrit
              ? (b) => (
                  <Bouton variante="discret" aria-label={t("besoin.modifier", { nom: b.intitule })} onClick={() => saisie.ouvrir({ besoin: b })}>
                    {t("commun.modifier")}
                  </Bouton>
                )
              : undefined
          }
        />
      </section>
      <section className="card detail__zone" aria-labelledby="domaine-projets">
        <h2 id="domaine-projets" className="detail__titre">
          {t("besoin.projets")}
        </h2>
        <Tableau<Projet>
          legende={t("besoin.projets")}
          chemin={`/projets?domaine=${domaine.id}`}
          vide={t("besoin.aucun_projet")}
          colonnes={[
            {
              cle: "projet",
              titre: t("ptba.projet"),
              cellule: (p) => (
                <Link to="/projets/$id" params={{ id: p.id }} className="detail__lien detail__lien--long">
                  {p.code} — {p.intitule}
                </Link>
              ),
            },
            { cle: "entite", titre: t("projet.entite"), cellule: (p) => p.entite_nom },
            {
              cle: "alloue",
              titre: t("besoin.reparti"),
              montant: true,
              cellule: (p) => (p.alloue !== null ? argent(p.alloue) : t(p.taux_manquant ? "projet.taux_manquant" : "projet.sans_financement")),
            },
            { cle: "etat", titre: t("projet.etat"), cellule: (p) => <EtatDuProjet etat={p.statut} /> },
          ]}
        />
      </section>
    </>
  );
}
