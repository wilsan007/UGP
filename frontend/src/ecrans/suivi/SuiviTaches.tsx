import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Info } from "../../shared/gabarits/ChargerFiche";
import { Grille } from "../../shared/liste/Grille";
import type { ColonneGrille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { Bouton } from "../../shared/ui/Bouton";
import { CHEZ } from "../dossiers/donnees";
import type { Tache } from "./donnees";
import { fermee, STATUTS, useBilan } from "./donnees";
import { ActionsDeLaTache, AvancementDeLaTache } from "./ActionsDeLaTache";
import { EtatDeLaTache } from "./EtatDeLaTache";
import { PlanDuPtba } from "./PlanDuPtba";
import { Preuve } from "./Preuve";
import { SaisieTache } from "./SaisieTache";
import "../../shared/gabarits/detail.css";
import "./suivi.css";

/** Le tableau de suivi : tout, ou les tâches d'un projet ou d'un dossier. Une tâche n'y est faite qu'avec son document. */
export function SuiviTaches({ projet, dossier, ecrit }: { projet?: string; dossier?: string; ecrit: boolean }) {
  const { t, i18n } = useTranslation();
  const naviguer = useNavigate();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { zone, ...saisie } = useSaisie<true>();
  const borne = projet ? `?projet=${projet}` : dossier ? `?dossier=${dossier}` : "";
  const bilan = useBilan(borne).data;
  const colonnes: ColonneGrille<Tache>[] = [
    {
      cle: "intitule",
      titre: t("tache.intitule"),
      tri: "croissant",
      cellule: (x) => (
        <>
          <Link to="/projets/suivi/$id" params={{ id: x.id }} className="detail__lien detail__lien--long">
            {x.intitule}
          </Link>
          {x.activite && <span className="muted suivi__dessous">{x.activite}</span>}
        </>
      ),
    },
    ...(borne ? [] : [{ cle: "rattachement", titre: t("tache.rattachement"), tri: "croissant" as const, cellule: (x: Tache) => x.rattachement }]),
    { cle: "responsable", titre: t("tache.responsable"), cellule: (x) => x.responsable },
    { cle: "echeance", titre: t("tache.echeance"), tri: "croissant", cellule: (x) => afficherDate(x.echeance, i18n.language) },
    { cle: "statut", titre: t("tache.etat"), cellule: (x) => <EtatDeLaTache tache={x} /> },
    { cle: "chez", titre: t("dossier.chez"), cellule: (x) => (fermee(x) ? t("commun.sans_objet") : t(`dossier.chez_${x.chez}`)) },
    { cle: "avancement", titre: t("tache.avancement"), cellule: (x) => <AvancementDeLaTache tache={x} /> },
    { cle: "actions", titre: t("tache.actions"), cellule: (x) => <ActionsDeLaTache tache={x} ecrit={ecrit} /> },
    {
      cle: "mouvement",
      titre: t("tache.colonne_echanges"),
      tri: "decroissant",
      cellule: (x) => (
        <>
          {t("tache.nombre", { count: x.evenements })}
          {x.renvois > 0 && <span className="muted suivi__dessous">{t("tache.renvois", { count: x.renvois })}</span>}
        </>
      ),
    },
    {
      cle: "preuve",
      titre: t("tache.preuve"),
      cellule: (x) =>
        x.document_id ? (
          <Preuve id={x.document_id} nom={x.document_nom ?? t("tache.document")} />
        ) : (
          <span className="muted">{x.statut === "annulee" ? t("commun.sans_objet") : t("tache.a_deposer", { piece: x.piece_attendue || t("tache.document") })}</span>
        ),
    },
  ];
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {projet && <PlanDuPtba projet={projet} ecrit={ecrit} />}
      {bilan && bilan.total > 0 && (
        <dl className="detail__infos" aria-label={t("tache.bilan")}>
          <Info nom={t("tache.bilan_faites")}>{t("tache.bilan_sur", { faites: bilan.faites, total: bilan.total })}</Info>
          <Info nom={t("tache.bilan_retard")}>{bilan.en_retard}</Info>
          <Info nom={t("tache.bilan_corriger")}>{bilan.a_corriger}</Info>
        </dl>
      )}
      {ecrit && (
        <div className="actions">
          <Bouton variante="secondaire" aria-expanded={saisie.ouverte !== null} onClick={() => saisie.ouvrir(true)}>
            {t("tache.nouvelle")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && (
        <SaisieTache
          projet={projet}
          dossier={dossier}
          onFermer={saisie.fermer}
          onEnregistre={(x) => void naviguer({ to: "/projets/suivi/$id", params: { id: x.id } })}
        />
      )}
      <Grille<Tache>
        legende={t("tache.titre")}
        chemin={`/taches${borne}`}
        exportation={`/exports/taches.xlsx${borne}`}
        colonnes={colonnes}
        identifiant={(x) => x.id}
        recherche={recherche}
        onRecherche={useChangerRecherche()}
        chercher={t("tache.chercher")}
        filtres={[
          { cle: "statut", titre: t("tache.etat"), options: STATUTS.map((valeur) => ({ valeur, libelle: t(`tache.etat_${valeur}`) })) },
          { cle: "chez", titre: t("dossier.chez"), options: CHEZ.map((valeur) => ({ valeur, libelle: t(`dossier.chez_${valeur}`) })) },
          { cle: "retard", titre: t("tache.retard"), options: [{ valeur: "true", libelle: t("tache.en_retard") }, { valeur: "false", libelle: t("tache.a_temps") }] },
        ]}
        vide={ecrit ? t("tache.vide_saisie") : t("tache.vide")}
      />
    </div>
  );
}
