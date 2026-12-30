import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { afficherDate } from "../../shared/dates";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { ChargerFiche, Info } from "../../shared/gabarits/ChargerFiche";
import { useVue } from "../../shared/liste/vue";
import { Bouton } from "../../shared/ui/Bouton";
import { Icon } from "../../shared/ui/icons";
import type { IconName } from "../../shared/ui/icons";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import { Onglets } from "../../shared/ui/Onglets";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Squelette } from "../../shared/ui/Squelette";
import { Pieces } from "../documents/Pieces";
import { useDevises, useDroitsDons } from "../dons/donnees";
import type { Dossier, EtatEtape, Evenement, Genre } from "./donnees";
import { ETAPES, frise, limiteReportable, PIECE_DE_L_ETAPE, TOUJOURS_REQUISES, useEvenements } from "./donnees";
import { Conditions } from "../suivi/Conditions";
import { MOMENTS_ACCORD, useDroitsTaches } from "../suivi/donnees";
import { SuiviTaches } from "../suivi/SuiviTaches";
import { EtatDuDossier } from "./EtatDuDossier";
import { SaisieDossier } from "./SaisieDossier";
import { SaisieEvenement } from "./SaisieEvenement";
import "../../shared/gabarits/detail.css";
import "./dossiers.css";

const ONGLETS = ["historique", "conditions", "suivi", "documents"] as const;
const PIECES = ["requete", "evaluation", "approbation", "convention", "texte_officiel", "avis_juridique", "entree_vigueur", "correspondance", "autre"] as const;
const ICONES: Record<EtatEtape, IconName> = { franchie: "check", non_requise: "forward", non_renseignee: "info", en_cours: "clock", arretee: "close", a_venir: "info" };

export function FicheDossier() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  return (
    <ChargerFiche<Dossier> chemin={`/dossiers/${encodeURIComponent(id)}`} liste="/dons/dossiers" retour={t("dossier.retour")} titre={t("dossier.fiche")}>
      {(dossier) => <Fiche key={dossier.id} dossier={dossier} />}
    </ChargerFiche>
  );
}

function Fiche({ dossier }: { dossier: Dossier }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsDons();
  const { decimales } = useDevises();
  const { suit, conditions } = useDroitsTaches();
  const naviguer = useNavigate();
  const [onglet] = useVue(ONGLETS, "historique");
  const { data, error } = useEvenements(dossier.id);
  const evenements = data?.lignes ?? [];
  const { zone, ...saisie } = useSaisie<"modifier" | Genre>();
  const enCours = dossier.statut === "en_cours";
  const gestes: Genre[] = [
    "franchie",
    ...(TOUJOURS_REQUISES.includes(dossier.etape) ? [] : (["non_requise"] as const)),
    "echange",
    ...(limiteReportable(dossier) ? (["report"] as const) : []),
    // Rien avant la première étape ; après la signature, on ne revient qu'à elle.
    ...(dossier.etape === ETAPES[0] || (dossier.signe && dossier.etape === "signature") ? [] : (["retour"] as const)),
    "refuse",
    "abandonne",
  ];
  const choisirOnglet = (vue: string) => {
    saisie.oublier();
    void naviguer({ to: ".", search: { vue } as never, replace: true, resetScroll: false });
  };
  return (
    <>
      <PageEntete titre={dossier.intitule} intro={t("don.sous_titre", { code: dossier.code, donateur: dossier.donateur_nom })}>
        <EtatDuDossier statut={dossier.statut} />
      </PageEntete>
      <section className="card" aria-labelledby="dossier-etapes">
        <h2 id="dossier-etapes" className="detail__titre">
          {t("dossier.etapes")}
        </h2>
        <ol className="etapes">
          {frise(dossier, evenements).map(({ etape, etat, date }) => (
            <li key={etape} className={`etapes__pas etapes__pas--${etat}`} aria-current={etat === "en_cours" ? "step" : undefined}>
              <span className="etapes__puce" aria-hidden="true">
                <Icon name={ICONES[etat]} size={16} />
              </span>
              <strong>{t(`dossier.etape_${etape}`)}</strong>
              <span className="muted">
                {t(`dossier.pas_${etat}`)}
                {date && ` · ${afficherDate(date, i18n.language)}`}
              </span>
            </li>
          ))}
        </ol>
        {enCours && (
          <p>
            {t("dossier.attend", { chez: t(`dossier.chez_${dossier.chez}`), jours: t("dossier.jours", { count: dossier.jours ?? 0 }) })}
          </p>
        )}
        {enCours && dossier.conditions_ouvertes > 0 && <p>{t("dossier.conditions", { count: dossier.conditions_ouvertes })}</p>}
        {enCours && limiteReportable(dossier) && <DateLimite dossier={dossier} />}
      </section>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {ecrit && enCours && (
          <div className="actions">
            {gestes.map((geste) => (
              <Bouton key={geste} variante={geste === "franchie" ? "primaire" : "secondaire"} onClick={() => saisie.ouvrir(geste)}>
                {t(`dossier.geste_${geste}`)}
              </Bouton>
            ))}
            {!dossier.signe && (
              <Bouton variante="secondaire" onClick={() => saisie.ouvrir("modifier")}>
                {t("commun.modifier")}
              </Bouton>
            )}
          </div>
        )}
        {saisie.ouverte === "modifier" && (
          <SaisieDossier dossier={dossier} onFermer={saisie.fermer} onEnregistre={() => saisie.reussir(t("dossier.modifie"))} />
        )}
        {saisie.ouverte && saisie.ouverte !== "modifier" && (
          <SaisieEvenement
            key={saisie.ouverte}
            dossier={dossier}
            genre={saisie.ouverte}
            onFermer={saisie.fermer}
            onEnregistre={() => saisie.reussir(t("dossier.note_faite"))}
          />
        )}
      </div>
      <section className="card" aria-label={t("dossier.infos")}>
        <dl className="detail__infos">
          <Info nom={t("dossier.nature")}>{t(`dossier.nature_${dossier.nature}`)}</Info>
          <Info nom={t("dossier.montant_demande")}>
            <Montant valeur={dossier.montant_demande} decimales={decimales(dossier.devise)} devise={dossier.devise} />
          </Info>
          <Info nom={t("dossier.demandeur")}>{dossier.entite_nom}</Info>
          <Info nom={t("dossier.besoin")}>{dossier.besoin_intitule ?? t("commun.non_renseigne")}</Info>
          {dossier.nature === "don" && (
            <Info nom={t("dossier.don")}>
              {dossier.don_id ? (
                <Link to="/dons/$id" params={{ id: dossier.don_id }} className="detail__lien">
                  {t("dossier.voir_don")}
                </Link>
              ) : (
                t("dossier.don_a_la_signature")
              )}
            </Info>
          )}
        </dl>
        {dossier.nature === "pret" && <p className="muted">{t("dossier.pret_hors_dons")}</p>}
      </section>
      <section className="card" aria-label={t("dossier.detail")}>
        <Onglets
          nom={t("dossier.detail")}
          onglets={ONGLETS.map((code) => ({ code, titre: t(`dossier.onglet_${code}`) }))}
          actif={onglet}
          onChange={choisirOnglet}
        >
          {onglet === "historique" &&
            (error ? (
              <Message variante="danger">{messageErreur(error, t)}</Message>
            ) : data ? (
              <Historique evenements={evenements} />
            ) : (
              <Squelette />
            ))}
          {onglet === "conditions" && (
            <Conditions
              dossier={dossier.id}
              // une fois l'accord en vigueur, il ne reste que la suite à promettre
              moments={!conditions ? [] : enCours ? MOMENTS_ACCORD : dossier.statut === "en_vigueur" ? MOMENTS_ACCORD.slice(1) : []}
              vide={t("condition.vide_dossier")}
            />
          )}
          {onglet === "suivi" && <SuiviTaches dossier={dossier.id} ecrit={suit(dossier.entite_id) && enCours} />}
          {onglet === "documents" && (
            <Pieces
              filtre={`dossier=${dossier.id}`}
              rattachement={{ dossier_id: dossier.id }}
              types={PIECES}
              type={PIECE_DE_L_ETAPE[dossier.etape] ?? "autre"}
              ecrit={ecrit && enCours}
              parFamille
              vide={t("document.vide")}
            />
          )}
        </Onglets>
      </section>
    </>
  );
}

/** Le temps qu'il reste pour signer, ou pour entrer en vigueur. Une date absente se dit aussi. */
function DateLimite({ dossier }: { dossier: Dossier }) {
  const { t, i18n } = useTranslation();
  const but = t(dossier.signe ? "dossier.but_vigueur" : "dossier.but_signature");
  const reste = dossier.jours_limite;
  if (dossier.date_limite === null || reste === null) return <p className="muted">{t("dossier.limite_absente", { but })}</p>;
  const date = afficherDate(dossier.date_limite, i18n.language);
  if (reste < 0) return <Message variante="danger" resultat={false}>{t("dossier.limite_depassee", { but, date })}</Message>;
  const phrase = t("dossier.limite_reste", { but, date, jours: t("dossier.jours", { count: reste }) });
  return reste <= 30 ? <Message variante="attention">{phrase}</Message> : <p>{phrase}</p>;
}

/** Tout ce qui est arrivé, le plus récent d'abord. Rien ne s'y corrige : une erreur se rattrape par un événement de plus. */
function Historique({ evenements }: { evenements: Evenement[] }) {
  const { t, i18n } = useTranslation();
  const { decimales } = useDevises();
  const date = (iso: string) => afficherDate(iso, i18n.language);
  if (evenements.length === 0) return <p className="muted">{t("dossier.historique_vide")}</p>;
  return (
    <ol className="historique">
      {evenements.map((e) => (
        <li key={e.id} data-testid="evenement">
          <strong>{t(`dossier.evenement_${e.genre}`, { etape: t(`dossier.etape_${e.etape}`) })}</strong>
          <span className="muted">
            {t("dossier.evenement_qui", { date: date(e.date_evenement), qui: e.par_nom, chez: t(`dossier.chez_${e.chez}`) })}
          </span>
          {e.montant !== null && e.devise !== null && e.date_debut !== null && e.date_fin !== null && (
            <span>
              <Montant valeur={e.montant} decimales={decimales(e.devise)} devise={e.devise} /> ·{" "}
              {t("projet.periode", { debut: date(e.date_debut), fin: date(e.date_fin) })}
            </span>
          )}
          {e.date_limite && <span>{t("dossier.limite_notee", { date: date(e.date_limite) })}</span>}
          {e.note && <span className="historique__note">{e.note}</span>}
          {(e.reference || e.document_nom) && <span className="muted">{[e.reference, e.document_nom].filter(Boolean).join(" · ")}</span>}
        </li>
      ))}
    </ol>
  );
}
