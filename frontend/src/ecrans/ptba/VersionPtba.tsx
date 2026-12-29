import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { telechargerFichier } from "../../shared/api/telecharger";
import { afficherJour } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import type { PageListe } from "../../shared/liste/recherche";
import { useVue } from "../../shared/liste/vue";
import { estNul, formater } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Onglets } from "../../shared/ui/Onglets";
import { Squelette } from "../../shared/ui/Squelette";
import { useDevises } from "../dons/donnees";
import type { Composante, Financement, Projet } from "../projets/donnees";
import { useComposantes } from "../projets/donnees";
import { AvisDuPlan } from "./AvisDuPlan";
import type { Activite, Ptba } from "./donnees";
import { enCours, useDecide, useDetail } from "./donnees";
import { EtatDuPtba } from "./Etats";
import { GanttPtba } from "./GanttPtba";
import type { DonDuProjet } from "./TableauPtba";
import { IMPORTANCES, TableauPtba } from "./TableauPtba";

type Geste = { genre: "ajouter" | "soumettre" | "approuver" | "rejeter" } | { genre: "retirer"; activite: Activite };

const VUES = ["tableau", "gantt"] as const;

/** Une version du plan : son bandeau d'état, les gestes qu'elle permet, son tableau. */
export function VersionPtba({
  ptba,
  versions,
  projet,
  peutSaisir,
  annonce,
  onNouvelle,
}: {
  ptba: Ptba;
  /** Celles de l'année, la plus récente d'abord. */
  versions: Ptba[];
  projet: Projet;
  peutSaisir: boolean;
  annonce: string | null;
  onNouvelle: (nouvelle: Ptba, phrase: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const decide = useDecide();
  const { decimales } = useDevises();
  const { data: detail, error, refetch } = useDetail(ptba.id);
  const { zone, ...saisie } = useSaisie<Geste>();
  const [vue, choisirVue] = useVue(VUES, "tableau");
  const [refus, definirRefus] = useState<string | null>(null);
  const occupe = useRef(false);
  const modifiable = peutSaisir && ptba.statut === "brouillon";
  const dons = useDonsDuProjet(projet, modifiable);
  const composantes = useComposantes(projet).data?.lignes ?? [];

  // Les cellules partent l'une après l'autre : la dernière saisie est toujours la dernière enregistrée.
  const file = useRef<Promise<void>>(Promise.resolve());
  const refusees = useRef(new Set<string>());
  const [envoi, definirEnvoi] = useState<"enregistrement" | "enregistre" | null>(null);
  const suivre = useCallback((envoyer: () => Promise<void>) => {
    definirEnvoi("enregistrement");
    const suite = file.current.then(envoyer);
    file.current = suite.then(
      () => definirEnvoi("enregistre"),
      () => definirEnvoi(null),
    );
    return suite;
  }, []);
  const noterErreur = useCallback((cellule: string, enErreur: boolean) => {
    if (enErreur) refusees.current.add(cellule);
    else refusees.current.delete(cellule);
  }, []);

  // Le bouton qui a créé cette version a disparu avec l'ancienne : le curseur vient au compte rendu.
  const compteRendu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (annonce) compteRendu.current?.focus({ preventScroll: true });
  }, [annonce]);

  const ouvrir = (geste: Geste) => {
    definirRefus(null);
    saisie.ouvrir(geste);
  };
  /** Un geste confirmé : un seul envoi, et un refus se lit au-dessus du tableau. */
  async function faire(envoyer: () => Promise<void>) {
    if (occupe.current) return;
    occupe.current = true;
    definirRefus(null);
    try {
      await envoyer();
    } catch (erreur) {
      saisie.fermer();
      definirRefus(messageErreur(erreur, t));
    } finally {
      occupe.current = false;
    }
  }
  const poster = <T,>(suite: string, corps: Record<string, unknown> = {}) => appeler<T>(`/ptba/${ptba.id}/${suite}`, { methode: "POST", corps });

  const soumettre = () =>
    faire(async () => {
      await file.current; // la cellule qu'on vient de quitter compte
      if (refusees.current.size > 0) {
        saisie.fermer();
        definirRefus(t("ptba.cellules_refusees"));
        return;
      }
      await poster("soumission");
      saisie.reussir(t("ptba.soumis"));
    });
  const retirer = (activite: Activite) =>
    faire(async () => {
      await file.current;
      await appeler(`/activites/${activite.id}`, { methode: "DELETE" });
      for (const cellule of refusees.current) if (cellule.startsWith(activite.id)) refusees.current.delete(cellule);
      saisie.reussir(t("activite.retiree"));
    });
  const reviser = () => faire(async () => onNouvelle(await poster<Ptba>("revision"), t("ptba.revise")));

  const date = (instant: string | null) => (instant ? afficherJour(instant, i18n.language) : "");
  const enVigueur = versions.find((v) => v.statut === "approuve");
  const revisable = peutSaisir && !versions.some(enCours) && (ptba.statut === "approuve" || ptba.statut === "rejete");
  const aDecider = decide && ptba.statut === "soumis";
  const nombre = detail?.activites.length ?? 0;
  const avis = detail?.avis ?? [];
  const approuvable = detail !== undefined && avis.every((a) => a.avis === "favorable");
  const geste = saisie.ouverte;
  const fait = saisie.fait ?? (geste || refus ? null : annonce);
  return (
    <section className="card detail__zone" aria-label={t("ptba.legende", { annee: ptba.annee, version: ptba.version })}>
      <div className="ptba__bandeau">
        <EtatDuPtba etat={ptba.statut} />
        <p>
          {modifiable
            ? t("ptba.bandeau_brouillon_saisie")
            : t(`ptba.bandeau_${ptba.statut}`, { date: date(ptba.statut === "soumis" ? ptba.soumis_le : ptba.decide_le) })}{" "}
          {enVigueur && enVigueur.version !== ptba.version && ptba.statut !== "remplace" && t("ptba.en_vigueur", { version: enVigueur.version })}{" "}
          {detail?.comparee_a && t("ptba.compare", { version: detail.comparee_a })}
          {ptba.statut === "rejete" && <strong className="ptba__motif">{t("ptba.bandeau_motif", { motif: ptba.motif })}</strong>}
        </p>
      </div>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        <div ref={compteRendu} tabIndex={-1} className="detail__zone">
          {fait && <Message variante="succes">{fait}</Message>}
        </div>
        {refus && <Message variante="danger">{refus}</Message>}
        {modifiable && dons.data?.length === 0 && <Message variante="info">{t("ptba.sans_don")}</Message>}
        {dons.error && <Message variante="danger">{messageErreur(dons.error, t)}</Message>}
        <div className="actions">
          {modifiable && (dons.data?.length ?? 0) > 0 && (
            <Bouton variante="secondaire" onClick={() => ouvrir({ genre: "ajouter" })}>
              {t("activite.ajouter")}
            </Bouton>
          )}
          {modifiable && nombre > 0 && <Bouton onClick={() => ouvrir({ genre: "soumettre" })}>{t("ptba.soumettre")}</Bouton>}
          {aDecider && (
            <>
              {approuvable && <Bouton onClick={() => ouvrir({ genre: "approuver" })}>{t("ptba.approuver")}</Bouton>}
              <Bouton variante="secondaire" onClick={() => ouvrir({ genre: "rejeter" })}>
                {t("ptba.rejeter")}
              </Bouton>
            </>
          )}
          {revisable && (
            <Bouton variante="secondaire" onClick={() => void reviser()}>
              {t(ptba.statut === "rejete" ? "ptba.reviser_rejete" : "ptba.reviser")}
            </Bouton>
          )}
          {nombre > 0 && (
            <Bouton
              variante="discret"
              onClick={() =>
                void faire(async () => {
                  await file.current;
                  await telechargerFichier(`/exports/ptba.xlsx?ptba=${ptba.id}`);
                })
              }
            >
              {t("liste.exporter_xlsx")}
            </Bouton>
          )}
          {modifiable && (
            <span role="status" className="muted">
              {envoi && t(`ptba.${envoi}`)}
            </span>
          )}
        </div>
        {aDecider && detail && !approuvable && <p className="muted">{t("avis.approuver_apres")}</p>}
        {geste?.genre === "ajouter" && dons.data && (
          <SaisieActivites chemin={`/ptba/${ptba.id}/activites`} dons={dons.data} composantes={composantes} onFermer={saisie.fermer} />
        )}
        {geste?.genre === "retirer" && (
          <Confirmation
            key={geste.activite.id}
            titre={t("activite.retirer_question")}
            message={t("activite.retirer_effet", { intitule: geste.activite.intitule })}
            confirmer={t("activite.retirer")}
            renoncer={t("don.renoncer")}
            onConfirmer={() => void retirer(geste.activite)}
            onRenoncer={saisie.fermer}
          />
        )}
        {geste?.genre === "soumettre" && (
          <Confirmation
            titre={t("ptba.soumettre_question")}
            message={t("ptba.soumettre_effet")}
            confirmer={t("ptba.soumettre")}
            renoncer={t("don.renoncer")}
            danger={false}
            onConfirmer={() => void soumettre()}
            onRenoncer={saisie.fermer}
          />
        )}
        {geste?.genre === "approuver" && (
          <Confirmation
            titre={t("ptba.approuver_question")}
            message={
              enVigueur
                ? t("ptba.approuver_effet_remplace", { annee: ptba.annee, version: enVigueur.version })
                : t("ptba.approuver_effet", { annee: ptba.annee })
            }
            confirmer={t("ptba.approuver")}
            renoncer={t("don.renoncer")}
            danger={false}
            onConfirmer={() =>
              void faire(async () => {
                await poster("decision", { statut: "approuve" });
                saisie.reussir(t("ptba.approuve"));
              })
            }
            onRenoncer={saisie.fermer}
          />
        )}
        {geste?.genre === "rejeter" && (
          <Formulaire
            titre={t("ptba.rejeter_titre")}
            intro={t("ptba.rejeter_intro")}
            chemin={`/ptba/${ptba.id}/decision`}
            fixe={{ statut: "rejete" }}
            champs={[{ nom: "motif", etiquette: t("ptba.motif"), genre: "paragraphe", obligatoire: true, maximum: 2000 }]}
            onEnregistre={() => saisie.reussir(t("ptba.rejete"))}
            onFermer={saisie.fermer}
          />
        )}
      </div>
      {avis.length > 0 && <AvisDuPlan ptba={ptba} avis={avis} peutSaisir={peutSaisir} />}
      {error ? (
        <>
          <Message variante="danger">{messageErreur(error, t)}</Message>
          <div>
            <Bouton variante="secondaire" onClick={() => void refetch()}>
              {t("commun.reessayer")}
            </Bouton>
          </div>
        </>
      ) : !detail ? (
        <Squelette />
      ) : nombre === 0 ? (
        <div className="empty">
          <p role="status">{t(modifiable && dons.data?.length ? "ptba.sans_activite_saisie" : "ptba.sans_activite")}</p>
        </div>
      ) : (
        <Onglets
          nom={t("ptba.vues")}
          onglets={VUES.map((code) => ({ code, titre: t(`ptba.vue_${code}`) }))}
          actif={vue}
          onChange={choisirVue}
        >
          {vue === "gantt" ? (
            <GanttPtba annee={ptba.annee} activites={detail.activites} />
          ) : (
            <TableauPtba
              ptba={detail}
              modifiable={modifiable}
              dons={dons.data ?? []}
              composantes={composantes}
              suivre={suivre}
              onErreur={noterErreur}
              onRetirer={(activite) => ouvrir({ genre: "retirer", activite })}
            />
          )}
        </Onglets>
      )}
      {detail?.taux_manquant && <p className="muted">{t("ptba.taux_manquant")}</p>}
      {detail && detail.retirees.length > 0 && detail.comparee_a && (
        <div>
          <h2 className="detail__titre">{t("activite.retirees", { version: detail.comparee_a })}</h2>
          <ul className="ptba__retirees">
            {detail.retirees.map((a) => (
              <li key={a.id}>
                {t("activite.retiree_ligne", {
                  intitule: a.intitule,
                  don: a.don_code,
                  montant: `${formater(a.budget, i18n.language, decimales(a.devise))} ${a.devise}`,
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Les dons qui financent encore le projet : les seuls qu'une activité peut employer. */
function useDonsDuProjet(projet: Projet, actif: boolean) {
  const chemin = `/projets/${projet.id}/allocations`;
  return useQuery({
    queryKey: ["liste", chemin],
    queryFn: ({ signal }) => appeler<PageListe<Financement>>(chemin, { signal }),
    enabled: actif,
    select: (page): DonDuProjet[] =>
      page.lignes.filter((f) => !estNul(f.montant_alloue)).map((f) => ({ id: f.don_id, code: f.don_code, devise: f.devise })),
  });
}

/** Des activités à la suite : le don, le responsable et les trimestres restent d'une ligne à l'autre. */
function SaisieActivites({
  chemin,
  dons,
  composantes,
  onFermer,
}: {
  chemin: string;
  dons: DonDuProjet[];
  composantes: Composante[];
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const ouvertes = composantes.filter((c) => !estNul(c.montant));
  const trimestres = [1, 2, 3, 4].map((n) => ({ valeur: String(n), libelle: t("activite.trimestre_un", { debut: n }) }));
  return (
    <Formulaire
      titre={t("activite.ajouter")}
      chemin={chemin}
      avecId
      champs={[
        { nom: "intitule", etiquette: t("activite.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
        { nom: "responsable", etiquette: t("projet.responsable"), genre: "texte", obligatoire: true, maximum: 200, conserve: true },
        {
          nom: "don_id",
          etiquette: t("financement.don"),
          genre: "choix",
          obligatoire: true,
          conserve: true,
          choix: dons.map((d) => ({ valeur: d.id, libelle: t("activite.option_don", { code: d.code, devise: d.devise }) })),
        },
        ...(ouvertes.length > 0
          ? [
              {
                nom: "composante_id",
                etiquette: t("activite.composante"),
                genre: "choix" as const,
                conserve: true,
                choix: ouvertes.map((c) => ({
                  valeur: c.id,
                  libelle: t("activite.option_composante", { numero: c.numero, intitule: c.intitule, don: c.don_code }),
                })),
              },
            ]
          : []),
        { nom: "trimestre_debut", etiquette: t("activite.debut"), genre: "choix", obligatoire: true, conserve: true, choix: trimestres },
        { nom: "trimestre_fin", etiquette: t("activite.fin"), genre: "choix", obligatoire: true, conserve: true, choix: trimestres },
        { nom: "budget", etiquette: t("activite.budget"), genre: "montant", obligatoire: true, aide: t("activite.budget_aide") },
        { nom: "importance", etiquette: t("activite.importance"), genre: "choix", obligatoire: true, choix: IMPORTANCES, conserve: true, aide: t("activite.importance_aide") },
        { nom: "quantite", etiquette: t("activite.quantite"), genre: "montant", aide: t("activite.quantite_aide") },
        { nom: "unite", etiquette: t("activite.unite"), genre: "texte", maximum: 60, aide: t("activite.unite_aide") },
      ]}
      initiales={{ importance: "1", trimestre_debut: "1", trimestre_fin: "4", ...(dons.length === 1 && dons[0] ? { don_id: dons[0].id } : {}) }}
      onFermer={onFermer}
    />
  );
}
