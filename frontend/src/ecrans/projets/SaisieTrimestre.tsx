import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ErreurApi, appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import "../../shared/formulaire/formulaire.css";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { comparer, lireSaisie, pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Champ } from "../../shared/ui/Champ";
import { Message } from "../../shared/ui/Message";
import type { PageTrimestre } from "./donnees";
import { usePourcent } from "./Etats";

const TEXTE_MAX = 4000;
const COMMENTAIRE_MAX = 2000;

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
  const id = useId();
  const racine = useRef<HTMLFormElement>(null);
  const saisir = (valeur: string) => pourSaisie(valeur, i18n.language);
  const [connu, definirConnu] = useState(page.id);
  const [nouvelId] = useState(() => crypto.randomUUID());
  const [valeurs, definirValeurs] = useState(() => ({
    global: saisir(page.avancement_global),
    realisations: page.realisations,
    difficultes: page.difficultes,
    ...Object.fromEntries(page.activites.flatMap((a) => [[`r-${a.cle_activite}`, saisir(a.realise)], [`c-${a.cle_activite}`, a.commentaire]])),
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
    const lies = nom === "global" ? [nom, "difficultes"] : [nom, nom.replace(/^r-/, "c-")];
    definirErreurs((e) => Object.fromEntries(Object.entries(e).filter(([cle]) => !lies.includes(cle))));
  };
  /** Le pourcentage tapé, ou `null` : une chaîne exacte de 0 à 100, deux décimales au plus. */
  const lirePourcent = (nom: string): string | null => {
    const lu = lireSaisie(lire(nom), i18n.language);
    return lu !== null && /^\d+(\.\d{1,2})?$/.test(lu) && comparer(lu, "100") <= 0 ? lu : null;
  };
  const baisse = (nom: string, avant: string) => {
    const lu = lirePourcent(nom);
    return lu !== null && comparer(lu, avant) < 0;
  };
  const globalBaisse = page.avant !== null && baisse("global", page.avant.avancement_global);

  /** `envoyer` : l'explication d'une baisse globale n'est due qu'à l'envoi, comme au serveur. */
  function verifier(envoyer: boolean): boolean {
    const trouvees: Record<string, string> = {};
    if (lirePourcent("global") === null) trouvees.global = t("maj.pourcent_invalide");
    for (const a of page.activites) {
      const [realise, commentaire] = [`r-${a.cle_activite}`, `c-${a.cle_activite}`];
      if (lirePourcent(realise) === null) trouvees[realise] = t("maj.pourcent_invalide");
      else if (baisse(realise, a.avant) && !lire(commentaire).trim()) trouvees[commentaire] = t("maj.baisse_a_expliquer");
    }
    if (envoyer && globalBaisse && !lire("difficultes").trim()) trouvees.difficultes = t("maj.baisse_globale");
    definirErreurs(trouvees);
    definirRefus(null);
    const premier = Object.keys(trouvees)[0];
    if (premier) definirCurseur({ nom: premier });
    return !premier;
  }

  async function enregistrer(envoyer: boolean) {
    if (enCours.current || !verifier(envoyer)) return;
    enCours.current = true;
    definirEnvoi(true);
    definirBrouillon(false);
    const contenu = {
      avancement_global: lirePourcent("global"),
      realisations: lire("realisations").trim(),
      difficultes: lire("difficultes").trim(),
      activites: page.activites.map((a) => ({
        cle_activite: a.cle_activite,
        realise: lirePourcent(`r-${a.cle_activite}`),
        commentaire: lire(`c-${a.cle_activite}`).trim(),
      })),
    };
    try {
      if (connu) {
        await appeler(`/rapports/${connu}`, { methode: "PATCH", corps: contenu });
      } else {
        await appeler("/rapports", {
          methode: "POST",
          corps: { id: nouvelId, projet_id: page.projet_id, annee: page.annee, trimestre: page.trimestre, ...contenu },
        });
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
      if (code === "BAISSE_A_EXPLIQUER" && erreur instanceof ErreurApi && erreur.champ === "difficultes") {
        definirErreurs({ difficultes: messageErreur(erreur, t) });
        definirCurseur({ nom: "difficultes" });
      } else definirRefus(code === "DEJA_EXISTANT" ? t("maj.deja_commencee") : messageErreur(erreur, t));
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
        aria-required={(nom === "difficultes" && globalBaisse) || undefined}
        aria-invalid={erreurs[nom] ? true : undefined}
        aria-describedby={erreurs[nom] ? `${id}-${nom}-erreur` : undefined}
        value={lire(nom)}
        onChange={(e) => poser(nom, e.target.value)}
      />
      {erreurs[nom] && <Erreur id={`${id}-${nom}-erreur`}>{erreurs[nom]}</Erreur>}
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
        <div className="formulaire__champs">
          <Champ
            name="global"
            etiquette={t("maj.global_saisie")}
            inputMode="decimal"
            autoComplete="off"
            aria-required
            readOnly={envoi}
            value={lire("global")}
            onChange={(e) => poser("global", e.target.value)}
            {...(page.avant ? { aide: t("maj.valeur_avant", { valeur: pourcent(page.avant.avancement_global) }) } : {})}
            {...(erreurs.global ? { erreur: erreurs.global } : {})}
          />
        </div>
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
                  <th scope="col">{t("maj.realise")}</th>
                  <th scope="col">{t("maj.commentaire")}</th>
                </tr>
              </thead>
              <tbody>
                {page.activites.map((a) => {
                  const nom = t("decaissement.option_activite", { numero: a.numero, intitule: a.intitule });
                  const [realise, commentaire] = [`r-${a.cle_activite}`, `c-${a.cle_activite}`];
                  const enBaisse = baisse(realise, a.avant);
                  return (
                    <tr key={a.cle_activite} data-testid="ligne">
                      <td data-label={t("activite.intitule")}>
                        <span>
                          {nom}
                          {a.hors_plan && <span className="muted"> {t("maj.hors_plan")}</span>}
                        </span>
                      </td>
                      <td data-label={t("maj.avant")} className="num">
                        {pourcent(a.avant)}
                      </td>
                      <td data-label={t("maj.realise")}>
                        <div className="maj__cellule">
                          <input
                            name={realise}
                            className="champ__saisie maj__pourcent"
                            inputMode="decimal"
                            autoComplete="off"
                            aria-label={t("maj.realise_de", { activite: nom })}
                            aria-required
                            aria-invalid={erreurs[realise] ? true : undefined}
                            aria-describedby={erreurs[realise] ? `${id}-${realise}` : undefined}
                            readOnly={envoi}
                            value={lire(realise)}
                            onChange={(e) => poser(realise, e.target.value)}
                          />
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
              if (!enCours.current && verifier(true)) definirQuestion(true);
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
