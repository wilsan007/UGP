import { useNavigate, useSearch } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { aujourdhui } from "../../shared/dates";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Selecteur } from "../../shared/ui/Selecteur";
import { Squelette } from "../../shared/ui/Squelette";
import type { Projet } from "../projets/donnees";
import { ferme, useDroitsProjets } from "../projets/donnees";
import { ChoixProjet } from "./ChoixProjet";
import type { Ptba, RecherchePtba } from "./donnees";
import { anneesProposees, useVersions } from "./donnees";
import { VersionPtba } from "./VersionPtba";

/** Le plan d'un projet : on choisit l'année et la version, puis on lit ou on prépare son tableau. */
export function PlanAnnuel({ projet }: { projet: Projet }) {
  const { t } = useTranslation();
  const naviguer = useNavigate();
  const recherche = useSearch({ strict: false }) as RecherchePtba;
  const { saisit } = useDroitsProjets();
  const { data, error, refetch } = useVersions(projet.id);
  // Ce qui vient d'être fait se dit sur la version ouverte ensuite.
  const [annonce, definirAnnonce] = useState<string | null>(null);
  const courante = Number(aujourdhui().slice(0, 4));
  const annee = recherche.annee ?? courante;
  const versions = (data?.lignes ?? []).filter((v) => v.annee === annee);
  // Sans version demandée (ou une qui n'existe pas) : la plus récente.
  const ouverte = versions.find((v) => v.version === recherche.version) ?? versions[0];
  const annees = [...new Set([annee, ...anneesProposees(projet.date_debut, projet.date_fin, data?.lignes ?? [], courante)])].sort((a, b) => b - a);
  const peutSaisir = saisit(projet) && !ferme(projet);

  const aller = (choix: { annee: number; version?: number }) => {
    definirAnnonce(null);
    void naviguer({ to: "/ptba", search: { projet: projet.id, ...choix }, replace: true });
  };
  return (
    <>
      <PageEntete
        titre={t("ptba.titre", { annee })}
        intro={t("projet.sous_titre", { code: `${projet.code} — ${projet.intitule}`, entite: projet.entite_nom })}
      />
      <section className="card ptba__choix" aria-label={t("ptba.choix")}>
        <ChoixProjet etiquette={t("ptba.projet")} projet={projet} />
        <Selecteur
          etiquette={t("ptba.annee")}
          valeur={String(annee)}
          options={annees.map((a) => ({ valeur: String(a), libelle: String(a) }))}
          onChange={(a) => aller({ annee: Number(a) })}
        />
        {ouverte && (
          <Selecteur
            etiquette={t("ptba.version")}
            valeur={String(ouverte.version)}
            options={versions.map((v) => ({
              valeur: String(v.version),
              libelle: t("ptba.version_option", { version: v.version, etat: t(`ptba.etat_${v.statut}`) }),
            }))}
            onChange={(v) => aller({ annee, version: Number(v) })}
          />
        )}
      </section>
      {error ? (
        <section className="card">
          <Message variante="danger">{messageErreur(error, t)}</Message>
          <Bouton variante="secondaire" onClick={() => void refetch()}>
            {t("commun.reessayer")}
          </Bouton>
        </section>
      ) : !data ? (
        <Squelette />
      ) : ouverte ? (
        <VersionPtba
          key={ouverte.id}
          ptba={ouverte}
          versions={versions}
          projet={projet}
          peutSaisir={peutSaisir}
          annonce={annonce}
          onNouvelle={(nouvelle, phrase) => {
            aller({ annee, version: nouvelle.version });
            definirAnnonce(phrase);
          }}
        />
      ) : (
        <AucunPlan key={annee} projet={projet} annee={annee} peutSaisir={peutSaisir} onCree={() => definirAnnonce(t("ptba.cree"))} />
      )}
    </>
  );
}

function AucunPlan({ projet, annee, peutSaisir, onCree }: { projet: Projet; annee: number; peutSaisir: boolean; onCree: (cree: Ptba) => void }) {
  const { t } = useTranslation();
  const [id] = useState(() => crypto.randomUUID()); // le même si l'on réessaie : jamais deux plans
  const [refus, definirRefus] = useState<string | null>(null);
  const enCours = useRef(false);
  async function creer() {
    if (enCours.current) return;
    enCours.current = true;
    definirRefus(null);
    try {
      onCree(await appeler<Ptba>("/ptba", { methode: "POST", corps: { id, projet_id: projet.id, annee } }));
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      enCours.current = false;
    }
  }
  return (
    <section className="card">
      {refus && <Message variante="danger">{refus}</Message>}
      <div className="empty">
        <p role="status">{t(peutSaisir ? "ptba.aucun_saisie" : "ptba.aucun", { annee })}</p>
        {peutSaisir && <Bouton onClick={() => void creer()}>{t("ptba.creer", { annee })}</Bouton>}
      </div>
    </section>
  );
}
