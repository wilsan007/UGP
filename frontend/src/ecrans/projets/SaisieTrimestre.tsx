import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ErreurApi, appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import "../../shared/formulaire/formulaire.css";
import { Info } from "../../shared/gabarits/ChargerFiche";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { comparer, lireSaisie, pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { useQuantites } from "../ptba/Etats";
import "../ptba/ptba.css";
import type { LigneActivite, PageTrimestre } from "./donnees";
import { usePourcent } from "./Etats";

type Enregistree = Pick<PageTrimestre, "avancement_global">;

const TEXTE_MAX = 4000;
const COMMENTAIRE_MAX = 2000;

/** Une activité qui a une quantité prévue se mesure ; les autres se déclarent en pourcentage. */
const enQuantite = (a: LigneActivite) => a.quantite_prevue !== null;

/**
 * Le formulaire trimestriel, sur une page, prérempli avec les pourcentages du dernier trimestre validé.
 * Tout part en un seul envoi : la mise à jour est enregistrée entière, ou pas du tout.
 */
export function SaisieTrimestre({
  page,
  preuves,
  onEnvoyee,
}: {
  page: PageTrimestre;
  preuves: ReactNode;
  onEnvoyee: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { pourcent } = usePourcent();
  const { nombre } = useQuantites();
  const id = useId();
  const racine = useRef<HTMLFormElement>(null);
  const saisir = (valeur: string) => pourSaisie(valeur, i18n.language);
  /** L'avancement du projet, tel que le serveur l'a calculé en dernier. */
  const [global, definirGlobal] = useState<Enregistree>(page);
  const [connu, definirConnu] = useState(page.id);
  const [nouvelId] = useState(() => crypto.randomUUID());
  const [valeurs, definirValeurs] = useState(() => ({
    realisations: page.realisations,
    difficultes: page.difficultes,
    ...Object.fromEntries(page.activites.flatMap((a) => [[`r-${a.cle_activite}`, enQuantite(a) ? (a.quantite === null ? "" : saisir(a.quantite)) : saisir(a.realise)], [`c-${a.cle_activite}`, a.commentaire]])),
    ...Object.fromEntries(page.indicateurs.map((i) => [`i-${i.indicateur_id}`, i.valeur === null ? "" : saisir(i.valeur)])),
  }) as Record<string, string>);
  const [erreurs, definirErreurs] = useState<Record<string, string>>({});
  const [refus, definirRefus] = useState<string | null>(null);
  /** Le brouillon enregistré est celui qu'on a sous les yeux. */
  const [brouillon, definirBrouillon] = useState(false);
  const [question, definirQuestion] = useState(false);
  const [envoi, definirEnvoi] = useState(false);
  const enCours = useRef(false);
  const [curseur, definirCurseur] = useState<{ nom: string } | null>(null);
  useEffect(() => {
    if (curseur) racine.current?.querySelector<HTMLElement>(`[name="${curseur.nom}"]`)?.focus();
  }, [curseur]);

  const lire = (nom: string) => valeurs[nom] ?? "";
  const poser = (nom: string, valeur: string) => {
    definirBrouillon(false);
    definirValeurs((v) => ({ ...v, [nom]: valeur }));
    // Un pourcentage corrigé peut ne plus demander d'explication.
    const lies = [nom, nom.replace(/^r-/, "c-")];
    definirErreurs((e) => Object.fromEntries(Object.entries(e).filter(([cle]) => !lies.includes(cle))));
  };
  /** Le pourcentage tapé, ou `null` : une chaîne exacte de 0 à 100, deux décimales au plus. */
  const lirePourcent = (nom: string): string | null => {
    const lu = lireSaisie(lire(nom), i18n.language);
    return lu !== null && /^\d+(\.\d{1,2})?$/.test(lu) && comparer(lu, "100") <= 0 ? lu : null;
  };
  const lireQuantite = (nom: string): string | null => {
    const lu = lireSaisie(lire(nom), i18n.language);
    return lu !== null && /^\d{1,16}(\.\d{1,2})?$/.test(lu) ? lu : null;
  };
  const lireMesure = (a: LigneActivite) => (enQuantite(a) ? lireQuantite : lirePourcent)(`r-${a.cle_activite}`);
  /** La valeur d'un indicateur : un nombre, négatif compris, deux décimales au plus. */
  const lireValeur = (nom: string): string | null => {
    const lu = lireSaisie(lire(nom), i18n.language);
    return lu !== null && /^-?\d{1,16}(\.\d{1,2})?$/.test(lu) ? lu : null;
  };
  const lireIndicateur = (i: PageTrimestre["indicateurs"][number]) => lireValeur(`i-${i.indicateur_id}`);
  const baisse = (a: LigneActivite) => {
    const [lu, avant] = [lireMesure(a), enQuantite(a) ? a.quantite_avant : a.avant];
    return lu !== null && avant !== null && comparer(lu, avant) < 0;
  };

  function verifier(): boolean {
    const trouvees: Record<string, string> = {};
    for (const a of page.activites) {
      const [realise, commentaire] = [`r-${a.cle_activite}`, `c-${a.cle_activite}`];
      if (lireMesure(a) === null) trouvees[realise] = t(enQuantite(a) ? "maj.quantite_invalide" : "maj.pourcent_invalide");
      else if (baisse(a) && !lire(commentaire).trim()) trouvees[commentaire] = t(enQuantite(a) ? "maj.baisse_quantite" : "maj.baisse_a_expliquer");
    }
    for (const i of page.indicateurs) {
      const nom = `i-${i.indicateur_id}`;
      if (lire(nom).trim() && lireIndicateur(i) === null) trouvees[nom] = t("maj.valeur_invalide");
    }
    definirErreurs(trouvees);
    definirRefus(null);
    const premier = Object.keys(trouvees)[0];
    if (premier) definirCurseur({ nom: premier });
    return !premier;
  }

  async function enregistrer(envoyer: boolean) {
    if (enCours.current || !verifier()) return;
    enCours.current = true;
    definirEnvoi(true);
    definirBrouillon(false);
    const contenu = {
      realisations: lire("realisations").trim(),
      difficultes: lire("difficultes").trim(),
      activites: page.activites.map((a) => ({
        cle_activite: a.cle_activite,
        ...(enQuantite(a) ? { quantite: lireMesure(a) } : { realise: lireMesure(a) }),
        commentaire: lire(`c-${a.cle_activite}`).trim(),
      })),
      indicateurs: page.indicateurs.flatMap((i) => {
        const valeur = lireIndicateur(i);
        return valeur === null ? [] : [{ indicateur_id: i.indicateur_id, valeur }];
      }),
    };
    try {
      if (connu) {
        definirGlobal(await appeler<Enregistree>(`/rapports/${connu}`, { methode: "PATCH", corps: contenu }));
      } else {
        const creee = await appeler<Enregistree>("/rapports", {
          methode: "POST",
          corps: { id: nouvelId, projet_id: page.projet_id, annee: page.annee, trimestre: page.trimestre, ...contenu },
        });
        definirGlobal(creee);
        definirConnu(nouvelId);
      }
      if (!envoyer) {
        definirBrouillon(true);
        return;
      }
      await appeler(`/rapports/${connu ?? nouvelId}/soumission`, { methode: "POST", corps: {} });
      onEnvoyee();
    } catch (erreur) {
      const code = erreur instanceof ErreurApi ? erreur.code : "";
      definirRefus(code === "DEJA_EXISTANT" ? t("maj.deja_commencee") : messageErreur(erreur, t));
    } finally {
      enCours.current = false;
      definirEnvoi(false);
    }
  }

  const paragraphe = (nom: "realisations" | "difficultes") => (
    <div className="champ formulaire__large">
      <label className="champ__etiquette" htmlFor={`${id}-${nom}`}>
        {t(`maj.${nom}`)}
      </label>
      <textarea
        id={`${id}-${nom}`}
        name={nom}
        className="champ__saisie formulaire__paragraphe"
        rows={4}
        maxLength={TEXTE_MAX}
        readOnly={envoi}
        value={lire(nom)}
        onChange={(e) => poser(nom, e.target.value)}
      />
    </div>
  );

  return (
    <>
      <form
        ref={racine}
        id={`${id}-saisie`}
        className="card detail__zone"
        aria-labelledby={`${id}-titre`}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrer(false);
        }}
      >
        <h2 id={`${id}-titre`} className="detail__titre">
          {t("maj.saisie")}
        </h2>
        <p className="muted">{page.avant ? t(page.id ? "maj.a_comparer" : "maj.preremplie", page.avant) : t("maj.premiere")}</p>
        <dl className="projet__suivi">
          <Info nom={t("maj.global")}>
            <strong>{pourcent(global.avancement_global)}</strong> <span className="muted">{t("maj.global_aide")}</span>
          </Info>
        </dl>
        <h3 className="titre-section">{t("maj.par_activite")}</h3>
        {!page.ptba_approuve && <Message variante="info">{t("maj.sans_ptba", { annee: page.annee })}</Message>}
        {page.activites.length > 0 && (
          <div className="table-defilante">
            <table className="table stacked maj__table">
              <caption className="visually-hidden">{t("maj.par_activite")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("activite.intitule")}</th>
                  <th scope="col" className="num">
                    {t("maj.avant")}
                  </th>
                  <th scope="col">{t("maj.mesure")}</th>
                  <th scope="col">{t("maj.commentaire")}</th>
                </tr>
              </thead>
              <tbody>
                {page.activites.map((a) => {
                  const nom = t("decaissement.option_activite", { numero: a.numero, intitule: a.intitule });
                  const [realise, commentaire] = [`r-${a.cle_activite}`, `c-${a.cle_activite}`];
                  const enBaisse = baisse(a);
                  const prevu = a.quantite_prevue !== null ? t("maj.sur_prevu", { prevu: nombre(a.quantite_prevue), unite: a.unite }) : null;
                  return (
                    <tr key={a.cle_activite} data-testid="ligne">
                      <td data-label={t("activite.intitule")}>
                        <span>
                          {nom}
                          {a.hors_plan && <span className="muted"> {t("maj.hors_plan")}</span>}
                        </span>
                      </td>
                      <td data-label={t("maj.avant")} className="num">
                        <span>
                          {pourcent(a.avant)}
                          {a.quantite_avant !== null && <span className="ptba__mesure">{`${nombre(a.quantite_avant)} ${a.unite}`}</span>}
                        </span>
                      </td>
                      <td data-label={t("maj.mesure")}>
                        <div className="maj__cellule">
                          <input
                            name={realise}
                            className="champ__saisie maj__pourcent"
                            inputMode="decimal"
                            autoComplete="off"
                            aria-label={t(prevu ? "maj.quantite_de" : "maj.realise_de", { activite: nom })}
                            aria-required
                            aria-invalid={erreurs[realise] ? true : undefined}
                            aria-describedby={[prevu && `${id}-${realise}-prevu`, erreurs[realise] && `${id}-${realise}`].filter(Boolean).join(" ") || undefined}
                            readOnly={envoi}
                            value={lire(realise)}
                            onChange={(e) => poser(realise, e.target.value)}
                          />
                          {prevu ? (
                            <span id={`${id}-${realise}-prevu`} className="muted">
                              {prevu}
                            </span>
                          ) : (
                            <span aria-hidden="true" className="muted">
                              %
                            </span>
                          )}
                          {erreurs[realise] && <Erreur id={`${id}-${realise}`}>{erreurs[realise]}</Erreur>}
                        </div>
                      </td>
                      <td data-label={t("maj.commentaire")}>
                        <div className="maj__cellule">
                          <textarea
                            name={commentaire}
                            className="champ__saisie maj__commentaire"
                            rows={1}
                            maxLength={COMMENTAIRE_MAX}
                            aria-label={t("maj.commentaire_de", { activite: nom })}
                            aria-required={enBaisse || undefined}
                            aria-invalid={erreurs[commentaire] ? true : undefined}
                            aria-describedby={enBaisse || erreurs[commentaire] ? `${id}-${commentaire}` : undefined}
                            readOnly={envoi}
                            value={lire(commentaire)}
                            onChange={(e) => poser(commentaire, e.target.value)}
                          />
                          {erreurs[commentaire] ? (
                            <Erreur id={`${id}-${commentaire}`}>{erreurs[commentaire]}</Erreur>
                          ) : (
                            enBaisse && (
                              <p id={`${id}-${commentaire}`} className="champ__aide">
                                {t("maj.baisse_aide")}
                              </p>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {page.indicateurs.length > 0 && (
          <>
            <h3 className="titre-section">{t("maj.indicateurs")}</h3>
            <p className="muted">{t("maj.indicateurs_aide")}</p>
            <div className="formulaire__champs">
              {page.indicateurs.map((ind) => {
                const nom = `i-${ind.indicateur_id}`;
                const etiquette = `${ind.numero}. ${ind.intitule}${ind.unite ? ` (${ind.unite})` : ""}`;
                return (
                  <div key={ind.indicateur_id} className="champ">
                    <label className="champ__etiquette" htmlFor={`${id}-${nom}`}>
                      {etiquette}
                    </label>
                    <input
                      id={`${id}-${nom}`}
                      name={nom}
                      className="champ__saisie maj__pourcent"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-describedby={`${id}-${nom}-repere`}
                      readOnly={envoi}
                      value={lire(nom)}
                      onChange={(e) => poser(nom, e.target.value)}
                    />
                    <p id={`${id}-${nom}-repere`} className="champ__aide">
                      {t("maj.indicateur_repere", {
                        depart: ind.depart,
                        cible: ind.cible ?? t("commun.sans_objet"),
                        mesure: ind.mesure ?? t("commun.sans_objet"),
                      })}
                    </p>
                    {erreurs[nom] && <Erreur id={`${id}-${nom}-erreur`}>{erreurs[nom]}</Erreur>}
                  </div>
                );
              })}
            </div>
          </>
        )}
        <div className="formulaire__champs">
          {paragraphe("realisations")}
          {paragraphe("difficultes")}
        </div>
      </form>
      {preuves}
      <section className="card detail__zone" aria-label={t("maj.envoi")}>
        {refus && <Message variante="danger">{refus}</Message>}
        {question && (
          <Confirmation
            titre={t("maj.envoyer_question")}
            message={t("maj.envoyer_effet")}
            confirmer={t("maj.envoyer")}
            renoncer={t("don.renoncer")}
            danger={false}
            onConfirmer={() => {
              definirQuestion(false);
              void enregistrer(true);
            }}
            onRenoncer={() => definirQuestion(false)}
          />
        )}
        <div className="formulaire__actions">
          <Bouton
            aria-busy={envoi || undefined}
            onClick={() => {
              if (!enCours.current && verifier()) definirQuestion(true);
            }}
          >
            {t("maj.envoyer")}
          </Bouton>
          <Bouton type="submit" form={`${id}-saisie`} variante="secondaire" aria-busy={envoi || undefined}>
            {t("maj.enregistrer")}
          </Bouton>
          <p role="status" className="formulaire__serie">
            {brouillon && t("maj.fait_brouillon")}
          </p>
        </div>
      </section>
    </>
  );
}

function Erreur({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="champ__erreur" role="alert">
      {children}
    </p>
  );
}
