import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherDate, aujourdhui } from "../../shared/dates";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { ChargerFiche, Info } from "../../shared/gabarits/ChargerFiche";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { useVue } from "../../shared/liste/vue";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import { Onglets } from "../../shared/ui/Onglets";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Pieces } from "../documents/Pieces";
import { useDevises } from "../dons/donnees";
import { useDroitsTaches } from "../suivi/donnees";
import { SuiviTaches } from "../suivi/SuiviTaches";
import { ChangerMinistere } from "./ChangerMinistere";
import type { EtatProjet, Projet } from "./donnees";
import { ETAPES, etatJalon, ferme, useDroitsProjets, useJalons, useMisesAJour } from "./donnees";
import { Barre, EtatDuJalon, EtatDuProjet, FeuDuProjet, usePourcent } from "./Etats";
import { OngletComposantes } from "./OngletComposantes";
import { OngletResultats } from "./OngletResultats";
import { OngletFinancements } from "./OngletFinancements";
import { OngletHistorique } from "./OngletHistorique";
import { OngletJalons } from "./OngletJalons";
import { OngletMiseEnPlace } from "./OngletMiseEnPlace";
import { OngletMisesAJour } from "./OngletMisesAJour";
import { SaisieProjet } from "./SaisieProjet";
import "./projets.css";

const ONGLETS = ["financements", "mise_en_place", "composantes", "resultats", "jalons", "suivi", "mises_a_jour", "documents",
  "historique"] as const;
/** Ce qui se joint à un projet ; la convention et ses avenants se joignent au don. */
const PIECES = ["preuve", "ptba", "tdr", "dao", "facture", "pv_reception", "rapport", "autre"] as const;

/** Les gestes offerts dans chaque état (plan, §7.1), et l'état où chacun mène. */
const GESTES = { suspendre: "suspendu", reprendre: "actif", clore: "clos", annuler: "annule" } as const;
type Geste = keyof typeof GESTES;
const OFFERTS: Record<EtatProjet, Geste[]> = {
  actif: ["suspendre", "clore", "annuler"],
  suspendu: ["reprendre", "clore", "annuler"],
  clos: [],
  annule: [],
};

export function FicheProjet() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  return (
    <ChargerFiche<Projet>
      chemin={`/projets/${encodeURIComponent(id)}`}
      liste="/projets"
      retour={t("projet.retour")}
      titre={t("projet.fiche")}
    >
      {(projet) => <Fiche key={projet.id} projet={projet} />}
    </ChargerFiche>
  );
}

function Fiche({ projet }: { projet: Projet }) {
  const { t, i18n } = useTranslation();
  const { ecrit, saisit, engage } = useDroitsProjets();
  const { suit } = useDroitsTaches();
  const naviguer = useNavigate();
  const [onglet] = useVue(ONGLETS, "financements");
  const { zone, ...saisie } = useSaisie<"modifier" | "ministere" | Geste>();
  const [refus, definirRefus] = useState<string | null>(null);
  const enCours = useRef(false);
  const ouverte = saisie.ouverte;
  const date = (iso: string) => afficherDate(iso, i18n.language);

  // Changer d'onglet oublie la recherche du précédent, sans ajouter d'entrée à l'historique.
  const choisirOnglet = (vue: string) => {
    definirRefus(null);
    saisie.oublier();
    void naviguer({ to: ".", search: { vue } as never, replace: true, resetScroll: false });
  };
  const ouvrir = (quoi: "modifier" | "ministere" | Geste) => {
    definirRefus(null);
    saisie.ouvrir(quoi);
  };
  async function changerEtat(geste: Geste) {
    if (enCours.current) return;
    enCours.current = true;
    saisie.fermer();
    try {
      await appeler(`/projets/${projet.id}`, { methode: "PATCH", corps: { statut: GESTES[geste] } });
      saisie.reussir(t(`projet.fait_${geste}`));
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      enCours.current = false;
    }
  }

  return (
    <>
      <PageEntete titre={projet.intitule} intro={t("projet.sous_titre", { code: projet.code, entite: projet.entite_nom })}>
        <EtatDuProjet etat={projet.statut} />
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {refus && <Message variante="danger">{refus}</Message>}
        {ecrit && !ferme(projet) && (
          <div className="actions">
            <Bouton variante="secondaire" onClick={() => ouvrir("modifier")}>
              {t("commun.modifier")}
            </Bouton>
            <Bouton variante="secondaire" onClick={() => ouvrir("ministere")}>
              {t("projet.ministere_titre")}
            </Bouton>
            {OFFERTS[projet.statut].map((geste) => (
              <Bouton key={geste} variante="secondaire" onClick={() => ouvrir(geste)}>
                {t(`projet.geste_${geste}`)}
              </Bouton>
            ))}
          </div>
        )}
        {ouverte === "modifier" && (
          <SaisieProjet projet={projet} onFermer={saisie.fermer} onEnregistre={() => saisie.reussir(t("projet.modifie"))} />
        )}
        {ouverte === "ministere" && (
          <ChangerMinistere
            projet={projet}
            onEnregistre={() => saisie.reussir(t("projet.ministere_fait"))}
            onRefus={(message) => {
              saisie.fermer();
              definirRefus(message);
            }}
            onFermer={saisie.fermer}
          />
        )}
        {ouverte && ouverte !== "modifier" && ouverte !== "ministere" && (
          <Confirmation
            titre={t(`projet.question_${ouverte}`)}
            message={t(`projet.effet_${ouverte}`)}
            confirmer={t(`projet.geste_${ouverte}`)}
            renoncer={t("don.renoncer")}
            danger={ouverte === "annuler" || ouverte === "clore"}
            onConfirmer={() => void changerEtat(ouverte)}
            onRenoncer={saisie.fermer}
          />
        )}
      </div>
      <div className="detail__cartes">
        <Avancement projet={projet} />
        <Surveillance projet={projet} />
      </div>
      <section className="card" aria-label={t("projet.infos")}>
        <dl className="detail__infos">
          <Info nom={t("projet.domaine")}>{projet.domaine_nom}</Info>
          <Info nom={t("projet.responsable")}>{projet.responsable}</Info>
          <Info nom={t("projet.debut")}>{date(projet.date_debut)}</Info>
          <Info nom={t("projet.fin")}>{date(projet.date_fin)}</Info>
          <Info nom={t("ecran.ptba")}>
            <Link to="/ptba" search={{ projet: projet.id }} className="detail__lien">
              {t("projet.voir_ptba")}
            </Link>
          </Info>
        </dl>
        {projet.description && <p className="projet__texte">{projet.description}</p>}
      </section>
      <section className="card" aria-label={t("projet.detail")}>
        <Onglets
          nom={t("projet.detail")}
          onglets={ONGLETS.map((code) => ({ code, titre: t(`projet.onglet_${code}`) }))}
          actif={onglet}
          onChange={choisirOnglet}
        >
          {onglet === "financements" && <OngletFinancements projet={projet} />}
          {onglet === "mise_en_place" && <OngletMiseEnPlace projet={projet} />}
          {onglet === "composantes" && <OngletComposantes projet={projet} />}
          {onglet === "resultats" && <OngletResultats projet={projet} />}
          {onglet === "jalons" && <OngletJalons projet={projet} />}
          {onglet === "suivi" && <SuiviTaches projet={projet.id} ecrit={suit(projet.entite_id) && !ferme(projet)} />}
          {onglet === "mises_a_jour" && <OngletMisesAJour projet={projet} />}
          {onglet === "historique" && <OngletHistorique projet={projet} />}
          {onglet === "documents" && (
            <Pieces
              filtre={`dossier_projet=${projet.id}`}
              rattachement={{ projet_id: projet.id }}
              types={engage(projet) ? [...PIECES, "convention_partenaire"] : PIECES}
              parFamille
              type="preuve"
              ecrit={saisit(projet)}
              vide={saisit(projet) ? t("document.vide_projet") : t("document.vide")}
            />
          )}
        </Onglets>
      </section>
    </>
  );
}

/** L'étape, les deux barres et ce qui les explique, et l'argent en devise de référence. */
function Avancement({ projet }: { projet: Projet }) {
  const { t } = useTranslation();
  const { pourcent, depense } = usePourcent();
  const { reference, decimales } = useDevises();
  const montant = (valeur: string | null) =>
    valeur !== null ? (
      <Montant valeur={valeur} decimales={decimales(reference)} devise={reference} />
    ) : projet.taux_manquant ? (
      t("projet.taux_manquant")
    ) : (
      t("projet.sans_financement")
    );
  return (
    <section className="card">
      <h2 className="detail__titre">{t("projet.avancement_titre")}</h2>
      <dl className="detail__chiffres">
        <Info nom={t("projet.etape")}>
          {t("projet.etape_rang", { etape: t(`projet.etape_${projet.etape}`), rang: ETAPES.indexOf(projet.etape) + 1, total: ETAPES.length })}
        </Info>
        <Barre
          nom={t("projet.avancement")}
          texte={pourcent(projet.taux_physique)}
          valeur={projet.taux_physique}
          detail={
            projet.activites > 0
              ? t("projet.activites_finies", { finies: projet.activites_terminees, total: projet.activites })
              : t("projet.aucune_activite")
          }
        />
        <Barre nom={t("projet.depense")} texte={depense(projet)} valeur={projet.taux_financier} />
        {projet.activites > 0 && (
          <>
            <Info nom={t("projet.depense_attendue")}>{pourcent(projet.taux_acquis)}</Info>
            <Info nom={t("projet.programmation")}>{pourcent(projet.programmation)}</Info>
            <Info nom={t("projet.realise_plan")}>{pourcent(projet.realise_plan)}</Info>
            <Info nom={t("projet.execution_plan")}>{pourcent(projet.taux_execution)}</Info>
          </>
        )}
        <Info nom={t("don.reparti")}>{montant(projet.alloue)}</Info>
        <Info nom={t("projet.montant_depense")}>{montant(projet.paye)}</Info>
      </dl>
      <p className="muted">{t("projet.avancement_aide")}</p>
      {projet.taux_manquant && <p className="muted">{t("projet.taux_manquant_aide")}</p>}
    </section>
  );
}

/** Le feu et ses raisons, la prochaine échéance, les difficultés du dernier rapport validé. */
function Surveillance({ projet }: { projet: Projet }) {
  const { t, i18n } = useTranslation();
  const jalons = useJalons(projet);
  const misesAJour = useMisesAJour(projet);
  const date = (iso: string) => afficherDate(iso, i18n.language);
  const prochain = jalons.data?.find((j) => !j.date_reelle); // la liste arrive par date prévue
  const validee = misesAJour.data?.lignes.find((m) => m.statut === "valide");
  const attente = (erreur: unknown) => (erreur ? messageErreur(erreur, t) : t("commun.chargement"));
  return (
    <section className="card">
      <h2 className="detail__titre">{t("projet.surveillance")}</h2>
      <dl className="projet__suivi">
        <Info nom={t("projet.feu")}>
          <FeuDuProjet projet={projet} />
          {projet.feu.raisons.length > 0 && (
            <ul className="projet__raisons">
              {projet.feu.raisons.map((raison) => (
                <li key={raison}>{raison}</li>
              ))}
            </ul>
          )}
        </Info>
        {!ferme(projet) && (
          <Info nom={t("projet.prochaine_echeance")}>
            {!jalons.data ? (
              attente(jalons.error)
            ) : prochain ? (
              <>
                {t("projet.echeance_jalon", { intitule: prochain.intitule, date: date(prochain.date_prevue) })}{" "}
                <EtatDuJalon etat={etatJalon(prochain, aujourdhui())} />
              </>
            ) : (
              t("projet.echeance_fin", { date: date(projet.date_fin) })
            )}
          </Info>
        )}
        <Info nom={validee ? t("projet.difficultes_de", { trimestre: validee.trimestre, annee: validee.annee }) : t("maj.difficultes")}>
          {!misesAJour.data ? (
            attente(misesAJour.error)
          ) : validee ? (
            <span className="projet__texte">{validee.difficultes || t("maj.aucune_difficulte")}</span>
          ) : (
            t("maj.aucune_validee")
          )}
        </Info>
      </dl>
    </section>
  );
}
