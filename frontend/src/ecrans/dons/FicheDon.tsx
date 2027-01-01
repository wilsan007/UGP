import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherDate } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { ChargerFiche, Info } from "../../shared/gabarits/ChargerFiche";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { Tableau } from "../../shared/liste/Tableau";
import { useVue } from "../../shared/liste/vue";
import { formater, pourSaisie, soustraire } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Montant } from "../../shared/ui/Montant";
import { Onglets } from "../../shared/ui/Onglets";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Pieces } from "../documents/Pieces";
import type { Allocation, Don, EtatDon } from "./donnees";
import { ferme, useDevises, useDroitsDons } from "./donnees";
import { EtatDuDon } from "./EtatDuDon";
import { OngletAvenants } from "./OngletAvenants";
import { OngletObligations } from "./OngletObligations";
import { OngletVersements } from "./OngletVersements";
import { SaisieDon } from "./SaisieDon";
import "../../shared/gabarits/detail.css";

const ONGLETS = ["repartition", "versements", "avenants", "obligations", "documents"] as const;

/** Ce qui se joint à un don ; factures et preuves se joignent à un projet. */
const PIECES = ["convention", "avenant", "correspondance", "rapport", "autre"] as const;

/** Les gestes offerts dans chaque état (plan, §7.1), et l'état où chacun mène. */
const GESTES = { activer: "actif", annuler: "annule", suspendre: "suspendu", reprendre: "actif", clore: "clos" } as const;
type Geste = keyof typeof GESTES;
const OFFERTS: Record<EtatDon, Geste[]> = {
  brouillon: ["activer", "annuler"],
  actif: ["suspendre", "clore"],
  suspendu: ["reprendre", "clore"],
  clos: [],
  annule: [],
};

export function FicheDon() {
  const { t } = useTranslation();
  const { id } = useParams({ strict: false }) as { id: string };
  return (
    <ChargerFiche<Don> chemin={`/dons/${encodeURIComponent(id)}`} liste="/dons" retour={t("don.retour")} titre={t("don.fiche")}>
      {(don) => <Fiche key={don.id} don={don} />}
    </ChargerFiche>
  );
}

function Fiche({ don }: { don: Don }) {
  const { t, i18n } = useTranslation();
  const { ecrit } = useDroitsDons();
  const { decimales } = useDevises();
  const naviguer = useNavigate();
  const [onglet] = useVue(ONGLETS, "repartition");
  const { zone, ...saisie } = useSaisie<{ geste: "modifier" | "accord" | "execution" | Geste }>();
  const [refus, definirRefus] = useState<string | null>(null);
  const enCours = useRef(false);
  const ouverte = saisie.ouverte?.geste;
  const date = (iso: string | null) => (iso ? afficherDate(iso, i18n.language) : t("commun.non_renseigne"));

  // Changer d'onglet oublie la recherche du précédent, sans ajouter d'entrée à l'historique.
  const choisirOnglet = (vue: string) => {
    definirRefus(null); // « Joignez la convention » n'a plus lieu d'être une fois qu'on y va
    saisie.oublier();
    void naviguer({ to: ".", search: { vue } as never, replace: true, resetScroll: false });
  };

  function demander(geste: Geste) {
    definirRefus(null);
    if (geste === "activer" && !don.date_signature) {
      definirRefus(t("don.signature_manque"));
      return;
    }
    saisie.ouvrir({ geste });
  }
  async function changerEtat(geste: Geste) {
    if (enCours.current) return;
    enCours.current = true;
    saisie.fermer();
    try {
      await appeler(`/dons/${don.id}/etat`, { methode: "POST", corps: { etat: GESTES[geste] } });
      saisie.reussir(t(`don.fait_${geste}`));
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      enCours.current = false;
    }
  }

  return (
    <>
      <PageEntete titre={don.intitule} intro={t("don.sous_titre", { code: don.code, donateur: don.donateur_nom })}>
        <EtatDuDon etat={don.statut} />
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {refus && <Message variante="danger">{refus}</Message>}
        {ecrit && (don.statut === "brouillon" || OFFERTS[don.statut].length > 0) && (
          <div className="actions">
            {don.statut === "brouillon" && (
              <Bouton
                variante="secondaire"
                onClick={() => {
                  definirRefus(null);
                  saisie.ouvrir({ geste: "modifier" });
                }}
              >
                {t("commun.modifier")}
              </Bouton>
            )}
            {!ferme(don) && (
              <Bouton
                variante="secondaire"
                onClick={() => {
                  definirRefus(null);
                  saisie.ouvrir({ geste: "accord" });
                }}
              >
                {t("don.accord_regler")}
              </Bouton>
            )}
            {!ferme(don) && don.statut !== "brouillon" && (
              <Bouton
                variante="secondaire"
                onClick={() => {
                  definirRefus(null);
                  saisie.ouvrir({ geste: "execution" });
                }}
              >
                {t("don.regler_execution")}
              </Bouton>
            )}
            {OFFERTS[don.statut].map((geste) => (
              <Bouton key={geste} variante={geste === "activer" ? "primaire" : "secondaire"} onClick={() => demander(geste)}>
                {t(`don.geste_${geste}`)}
              </Bouton>
            ))}
          </div>
        )}
        {ecrit && don.statut === "brouillon" && !ouverte && <p className="muted">{don.dossier_id ? t("don.avant_activation_dossier") : t("don.avant_activation")}</p>}
        {ouverte === "modifier" && (
          <SaisieDon don={don} onFermer={saisie.fermer} onEnregistre={() => saisie.reussir(t("don.modifie"))} />
        )}
        {ouverte === "accord" && (
          <Formulaire
            titre={t("don.accord_regler")}
            intro={t("don.accord_intro")}
            chemin={`/dons/${don.id}`}
            methode="PATCH"
            champs={[
              {
                nom: "accord_bailleur",
                etiquette: t("don.accord"),
                genre: "choix",
                obligatoire: true,
                choix: (["jamais", "seuil", "toujours"] as const).map((valeur) => ({ valeur, libelle: t(`don.accord_${valeur}`) })),
              },
              { nom: "accord_seuil", etiquette: t("don.accord_montant_en", { devise: don.devise }), genre: "montant", aide: t("don.accord_montant_aide") },
            ]}
            initiales={{ accord_bailleur: don.accord_bailleur, accord_seuil: don.accord_seuil ? pourSaisie(don.accord_seuil, i18n.language) : "" }}
            onEnregistre={() => saisie.reussir(t("don.accord_regle"))}
            onFermer={saisie.fermer}
          />
        )}
        {ouverte === "execution" && (
          <Formulaire
            titre={t("don.regler_execution")}
            chemin={`/dons/${don.id}`}
            methode="PATCH"
            champs={[
              { nom: "ugp", etiquette: t("don.ugp"), genre: "texte", maximum: 200, videVaut: "" },
              { nom: "agence_execution", etiquette: t("don.agence_execution"), genre: "texte", maximum: 200, videVaut: "" },
            ]}
            initiales={{ ugp: don.ugp, agence_execution: don.agence_execution }}
            onEnregistre={() => saisie.reussir(t("don.execution_reglee"))}
            onFermer={saisie.fermer}
          />
        )}
        {ouverte && ouverte !== "modifier" && ouverte !== "accord" && ouverte !== "execution" && (
          <Confirmation
            titre={t(`don.question_${ouverte}`)}
            message={t(`don.effet_${ouverte}`)}
            confirmer={t(`don.geste_${ouverte}`)}
            renoncer={t("don.renoncer")}
            danger={ouverte === "annuler" || ouverte === "clore"}
            onConfirmer={() => void changerEtat(ouverte)}
            onRenoncer={saisie.fermer}
          />
        )}
      </div>
      <Chiffres don={don} />
      <section className="card" aria-label={t("don.infos")}>
        <dl className="detail__infos">
          <Info nom={t("don.nature")}>{t(`don.nature_${don.nature}`)}</Info>
          <Info nom={t("don.dossier")}>
            {don.dossier_id ? (
              <Link to="/dons/dossiers/$id" params={{ id: don.dossier_id }} className="detail__lien">
                {t("don.voir_dossier")}
              </Link>
            ) : (
              don.sans_dossier_motif || t("commun.non_renseigne")
            )}
          </Info>
          <Info nom={t("don.accord")}>
            {don.accord_seuil
              ? t("don.accord_a_partir", { montant: `${formater(don.accord_seuil, i18n.language, decimales(don.devise))}\u00a0${don.devise}` })
              : t(`don.accord_${don.accord_bailleur}`)}
          </Info>
          <Info nom={t("don.ugp")}>{don.ugp || t("commun.non_renseigne")}</Info>
          <Info nom={t("don.agence_execution")}>{don.agence_execution || t("commun.non_renseigne")}</Info>
          <Info nom={t("don.signature")}>{date(don.date_signature)}</Info>
          <Info nom={t("don.debut")}>{date(don.date_debut)}</Info>
          <Info nom={t("don.fin")}>
            {date(don.date_fin_courante)}
            {don.date_fin_courante !== don.date_fin && ` ${t("don.fin_initiale", { date: date(don.date_fin) })}`}
          </Info>
        </dl>
      </section>
      <section className="card" aria-label={t("don.detail")}>
        <Onglets
          nom={t("don.detail")}
          onglets={ONGLETS.map((code) => ({ code, titre: t(`don.onglet_${code}`) }))}
          actif={onglet}
          onChange={choisirOnglet}
        >
          {onglet === "repartition" && <OngletRepartition don={don} />}
          {onglet === "versements" && <OngletVersements don={don} />}
          {onglet === "avenants" && <OngletAvenants don={don} />}
          {onglet === "obligations" && <OngletObligations don={don} />}
          {onglet === "documents" && (
            <Pieces
              filtre={`don=${don.id}`}
              rattachement={{ don_id: don.id }}
              types={PIECES}
              type={don.statut === "brouillon" ? "convention" : "avenant"}
              ecrit={ecrit}
              parFamille
              vide={ecrit ? t("document.vide_gestion") : t("document.vide")}
            />
          )}
        </Onglets>
      </section>
    </>
  );
}

/**
 * Les chiffres clés (plan, §7.4). Un ministère ne reçoit du serveur que sa part de ce qui est réparti,
 * engagé et dépensé : « non réparti » et « disponible » en seraient faux, ils ne lui sont pas montrés.
 */
function Chiffres({ don }: { don: Don }) {
  const { t } = useTranslation();
  const { centrale } = useDroitsDons();
  const { decimales } = useDevises();
  const chiffre = (nom: string, valeur: string) => (
    <Info nom={nom}>
      <Montant valeur={valeur} decimales={decimales(don.devise)} devise={don.devise} />
    </Info>
  );
  return (
    <div className="detail__cartes">
      <section className="card">
        <h2 className="detail__titre">{t("don.ensemble")}</h2>
        <dl className="detail__chiffres">
          {chiffre(t("don.montant"), don.montant)}
          {chiffre(t("don.recu"), don.recu)}
          {chiffre(t("don.reste_a_recevoir"), soustraire(don.montant, don.recu))}
        </dl>
      </section>
      <section className="card">
        <h2 className="detail__titre">{centrale ? t("don.emploi") : t("don.votre_part")}</h2>
        <dl className="detail__chiffres">
          {chiffre(t("don.reparti"), don.alloue)}
          {centrale && chiffre(t("don.non_reparti"), soustraire(don.montant, don.alloue))}
          {chiffre(t("don.engage"), don.engage)}
          {chiffre(t("don.depense"), don.paye)}
          {centrale && chiffre(t("don.disponible"), soustraire(soustraire(don.recu, soustraire(don.engage, don.engage_direct)), don.paye))}
        </dl>
      </section>
    </div>
  );
}

/** Les projets que le don finance. La répartition elle-même se fait depuis la fiche du projet. */
function OngletRepartition({ don }: { don: Don }) {
  const { t } = useTranslation();
  const { centrale } = useDroitsDons();
  const { decimales } = useDevises();
  const montant = (valeur: string) => <Montant valeur={valeur} decimales={decimales(don.devise)} devise={don.devise} />;
  return (
    <div className="detail__zone">
      {!centrale && <p className="muted">{t("don.repartition_part")}</p>}
      <Tableau<Allocation>
        legende={t("don.onglet_repartition")}
        chemin={`/dons/${don.id}/allocations`}
        vide={t("don.repartition_vide")}
        colonnes={[
          {
            cle: "projet",
            titre: t("don.projet"),
            cellule: (a) => (
              <Link to="/projets/$id" params={{ id: a.projet_id }} className="detail__lien detail__lien--long">
                {a.projet_code} — {a.projet_intitule}
              </Link>
            ),
          },
          { cle: "entite", titre: t("don.entite"), cellule: (a) => a.entite_nom },
          { cle: "alloue", titre: centrale ? t("don.reparti") : t("don.votre_part"), montant: true, cellule: (a) => montant(a.montant_alloue) },
          { cle: "engage", titre: t("don.engage"), montant: true, cellule: (a) => montant(a.engage) },
          { cle: "paye", titre: t("don.depense"), montant: true, cellule: (a) => montant(a.paye) },
        ]}
      />
    </div>
  );
}
