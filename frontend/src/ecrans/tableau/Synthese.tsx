import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ECRANS } from "../../app/ecrans";
import { afficherDate } from "../../shared/dates";
import { useVue } from "../../shared/liste/vue";
import { additionner, comparer, estNul, partDe, pourcentDe } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Icon } from "../../shared/ui/icons";
import type { IconName } from "../../shared/ui/icons";
import { Message } from "../../shared/ui/Message";
import { Onglets } from "../../shared/ui/Onglets";
import { Pastille } from "../../shared/ui/Pastille";
import { usePourcent } from "../projets/Etats";
import type { LigneProjet, Part, Tableau } from "./donnees";
import { DossiersEnCours } from "./DossiersEnCours";
import { ANNEES_PAR_DEFAUT } from "./periode";
import { AVenir, Bilan, Clos, DocumentsDuProjet, estFerme, Sommes, useMontant } from "./TroisTemps";
import { Vigilance } from "./Vigilance";
import "../../shared/liste/liste.css";
import "../../shared/ui/ui.css";

const CHIFFRES = ["accorde", "recu", "engage", "depense"] as const;
const ICONES: Record<(typeof CHIFFRES)[number], IconName> = {
  accorde: "dons",
  recu: "check",
  engage: "clock",
  depense: "decaissements",
};
const FEUX = { vert: "succes", orange: "attention", rouge: "alerte" } as const;
const PROJETS_VISIBLES = 10;
const TEMPS = ["a_venir", "en_cours", "clos"] as const;

/** La puce prend la couleur de l'écran dont elle porte l'icône, comme dans la barre du bas. */
function teinte(icone: IconName) {
  return { "--h": ECRANS.find((e) => e.code === icone)?.teinte ?? ECRANS[0].teinte } as CSSProperties;
}

/** Tête de section : un titre, une phrase, et une puce d'icône à droite (décorative). */
function EnteteSection({
  id,
  titre,
  sous,
  icone,
}: {
  id?: string;
  titre: string;
  sous?: string;
  icone: IconName;
}) {
  return (
    <div className="tableau__entete">
      <div>
        <h2 id={id} className="detail__titre">
          {titre}
        </h2>
        {sous && <p className="muted">{sous}</p>}
      </div>
      <span className="tableau__puce tinted" style={teinte(icone)} aria-hidden="true">
        <Icon name={icone} size={18} />
      </span>
    </div>
  );
}

/** Anneau de proportion : le pourcentage est écrit au centre, la légende suit en toutes lettres. */
export function Anneau({ part, legende }: { part: number; legende: string }) {
  const rayon = 26;
  const tour = 2 * Math.PI * rayon;
  const portion = Math.max(0, Math.min(100, part));
  return (
    <div className="tableau__anneau">
      <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <circle className="tableau__anneau-fond" cx="32" cy="32" r={rayon} />
        <circle
          className="tableau__anneau-trait"
          cx="32"
          cy="32"
          r={rayon}
          strokeDasharray={`${(portion / 100) * tour} ${tour}`}
        />
        <text className="tableau__anneau-valeur" x="32" y="37">
          {part > 0 && part < 1 ? "< 1" : Math.round(part)} %
        </text>
      </svg>
      <span className="muted">{legende}</span>
    </div>
  );
}

/** L'ensemble, puis les trois temps. L'écran en montre un à la fois ; la page d'impression, les trois à la suite. */
export function Synthese({ tableau, entier = false, periode }: {
  tableau: Tableau;
  entier?: boolean;
  periode?: ChoixPeriode;
}) {
  const { t } = useTranslation();
  const [temps, choisir] = useVue(TEMPS, "en_cours");
  const contenu = {
    a_venir: (
      <>
        <AVenir tableau={tableau} />
        <DossiersEnCours etapes={tableau.dossiers} />
      </>
    ),
    en_cours: (
      <>
        <Bilan champs={["mobilise", "recu", "decaisse"]} argent={tableau.en_cours} />
        <Projets projets={tableau.projets.filter((p) => !estFerme(p))} entier={entier} />
        <Repartitions tableau={tableau} />
        <PlanAnnuel tableau={tableau} />
      </>
    ),
    clos: <Clos tableau={tableau} />,
  };
  return (
    <>
      {periode && <Periode tableau={tableau} {...periode} />}
      <Argent tableau={tableau} />
      <TauxCles tableau={tableau} />
      <Vigilance tableau={tableau} />
      {entier ? (
        TEMPS.map((code) => (
          <section key={code} className="detail__zone" aria-labelledby={`tableau-${code}`}>
            <h2 id={`tableau-${code}`} className="detail__titre">
              {t(`tableau.temps_${code}`)}
            </h2>
            {contenu[code]}
          </section>
        ))
      ) : (
        <Onglets
          nom={t("tableau.temps")}
          onglets={TEMPS.map((code) => ({ code, titre: t(`tableau.temps_${code}`) }))}
          actif={temps}
          onChange={choisir}
        >
          <div className="detail__zone tableau__temps">{contenu[temps]}</div>
        </Onglets>
      )}
    </>
  );
}

type ChoixPeriode = { depuis: number | null; choisir: (depuis: number | null) => void };

/** Jusqu'où remontent les montants : de l'année en cours à la plus ancienne enregistrée, ou tout. */
function Periode({ tableau, depuis, choisir }: { tableau: Tableau } & ChoixPeriode) {
  const { t } = useTranslation();
  const id = useId();
  const annee = new Date().getFullYear();
  const plusAncienne = Math.min(tableau.periode.premiere_annee ?? annee, depuis ?? annee, annee - ANNEES_PAR_DEFAUT + 1);
  const annees = Array.from({ length: annee - plusAncienne + 1 }, (_, i) => annee - i);
  return (
    <div className="tableau__periode">
      <label className="champ__etiquette" htmlFor={id}>
        {t("tableau.periode")}
      </label>
      <select
        id={id}
        className="champ__saisie"
        value={depuis ?? "tout"}
        onChange={(e) => choisir(e.target.value === "tout" ? null : Number(e.target.value))}
      >
        {annees.map((debut) => (
          <option key={debut} value={debut}>
            {t("tableau.periode_depuis", { annee: debut, count: annee - debut + 1 })}
          </option>
        ))}
        <option value="tout">{t("tableau.periode_tout")}</option>
      </select>
      {depuis !== null && (
        <p className="muted">
          {t("tableau.periode_aide")}
          {tableau.non_renseignes.length > 0 && ` ${t("tableau.periode_pip")}`}
        </p>
      )}
    </div>
  );
}

/** Trois taux d'aujourd'hui, à côté de ceux de l'argent : ce qui est fait, ce que le plan consomme, ce qui alerte. */
function TauxCles({ tableau }: { tableau: Tableau }) {
  const { t } = useTranslation();
  const ouverts = tableau.projets.filter((p) => !estFerme(p));
  const mesures = ouverts.flatMap((p) => (p.taux_physique === null ? [] : [Number(p.taux_physique)]));
  const alertes = ouverts.filter((p) => p.feu.couleur !== "vert").length;
  const execution = tableau.ptba.taux_execution;
  const taux = [
    { cle: "avancement", part: mesures.length ? mesures.reduce((a, b) => a + b, 0) / mesures.length : null },
    { cle: "execution", part: execution === null ? null : Number(execution) },
    { cle: "alertes", part: ouverts.length ? (100 * alertes) / ouverts.length : null },
  ];
  return (
    <section aria-labelledby="tableau-taux" className="detail__zone">
      <h2 id="tableau-taux" className="visually-hidden">
        {t("tableau.taux_cles")}
      </h2>
      <div className="tableau__taux">
        {taux.map(({ cle, part }) => (
          <div key={cle} className="card tableau__taux-carte">
            <h3 className="tableau__nom">{t(`tableau.taux_${cle}`)}</h3>
            {part === null ? (
              <p className="muted">{t("commun.sans_objet")}</p>
            ) : (
              <Anneau part={part} legende={t(`tableau.taux_${cle}_aide`, { nombre: alertes, total: ouverts.length })} />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

type CleChiffre = (typeof CHIFFRES)[number];

/** Une case de montant : son nom, ses montants, puis sa part en anneau. La même partout, quel que soit le tenant. */
export function CaseChiffre({ cle, nom, icone, part, legende, children }: {
  cle: string;
  nom: string;
  icone: IconName;
  part: number | null;
  legende: string;
  children: ReactNode;
}) {
  return (
    <div className={`card tableau__chiffre tableau__chiffre--${cle}`} data-testid="case">
      <div className="tableau__chiffre-tete">
        <h3 className="tableau__nom">{nom}</h3>
        <span className="tableau__puce tableau__puce--petite tinted" style={teinte(icone)} aria-hidden="true">
          <Icon name={icone} size={16} />
        </span>
      </div>
      {children}
      {part !== null && <Anneau part={part} legende={legende} />}
    </div>
  );
}

/** Quatre chiffres, devise par devise, puis le total converti : il n'existe que si tous les taux existent. */
function Argent({ tableau }: { tableau: Tableau }) {
  const { t, i18n } = useTranslation();
  const montant = useMontant();
  const { chiffres, total_converti: total, devise_reference: reference, taux, devises_sans_taux: sansTaux } = tableau;
  const aConvertir = chiffres.some((c) => c.devise !== reference);
  // Le reçu se rapporte à l'accordé ; l'en cours de paiement et le décaissé, au reçu. Sur le total converti s'il
  // existe, sinon sur l'unique devise.
  const base = total ?? (chiffres.length === 1 ? chiffres[0]! : null);
  const inconnu = (cle: CleChiffre) => cle !== "accorde" && cle !== "depense" && tableau.non_renseignes.includes(cle);
  // Ce que le bailleur a versé est inconnu (PIP) : la part se rapporte alors à l'accordé, et la légende le dit.
  const rapport = (cle: CleChiffre) => (cle === "recu" || inconnu("recu") ? "accorde" : "recu");
  const part = (cle: CleChiffre) => {
    // Sur une période, un mouvement peut porter sur un don ou un versement plus ancien : la part peut passer 100 %.
    if (!base || cle === "accorde" || inconnu(cle)) return null;
    if (estNul(base[rapport(cle)])) return null; // rien de reçu : pas de pourcentage, plutôt qu'un zéro trompeur
    return pourcentDe(base[cle], base[rapport(cle)]);
  };
  return (
    <section aria-labelledby="tableau-argent" className="detail__zone">
      <h2 id="tableau-argent" className="visually-hidden">
        {t("tableau.argent")}
      </h2>
      <div className="tableau__chiffres">
        {CHIFFRES.map((cle) => (
          <CaseChiffre
            key={cle}
            cle={cle}
            nom={t(`tableau.${cle}`)}
            icone={ICONES[cle]}
            part={part(cle)}
            legende={t(`tableau.part_${rapport(cle)}`)}
          >
            {inconnu(cle) ? (
              <p className="muted">{t("tableau.non_renseigne")}</p>
            ) : (
              <ul className="tableau__montants">
                {chiffres.map((c) => (
                  <li key={c.devise}>{montant(c[cle], c.devise)}</li>
                ))}
              </ul>
            )}
            {aConvertir && total && !inconnu(cle) && (
              <p className="tableau__total">
                {t("tableau.soit")} {montant(total[cle], total.devise)}
              </p>
            )}
          </CaseChiffre>
        ))}
      </div>
      {aConvertir && !total && (
        <Message variante="attention">
          {sansTaux.length > 0 ? t("tableau.taux_manquant_devises", { devises: sansTaux.join(", ") }) : t("tableau.taux_manquant")}
        </Message>
      )}
      {aConvertir && total && taux.length > 0 && (
        <details className="tableau__conversion">
          <summary>{t("tableau.conversion")}</summary>
          <ul>
            {taux.map((applique) => (
              <li key={applique.devise}>
                {t("tableau.conversion_ligne", {
                  devise: applique.devise,
                  taux: applique.taux,
                  reference,
                  date: afficherDate(applique.date_taux, i18n.language),
                })}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Projets({ projets, entier }: { projets: LigneProjet[]; entier: boolean }) {
  const { t } = useTranslation();
  const { pourcent } = usePourcent();
  const [tout, definirTout] = useState(false);
  const montres = entier || tout ? projets : projets.slice(0, PROJETS_VISIBLES);
  const depense = (p: LigneProjet) =>
    p.taux_financier !== null ? pourcent(p.taux_financier) : t(p.taux_manquant ? "projet.taux_manquant" : "projet.sans_financement");
  const titres = [t("ptba.projet"), t("projet.entite"), t("projet.etape"), t("projet.feu"), t("tableau.mobilise"), t("tableau.decaisse"), t("projet.avancement")];
  return (
    <section className="card detail__zone tableau__section" aria-labelledby="tableau-projets">
      <EnteteSection id="tableau-projets" titre={t("tableau.projets_en_cours")} sous={t("tableau.sous_projets")} icone="projets" />
      {projets.length === 0 ? (
        <p className="muted">{t("tableau.aucun_projet")}</p>
      ) : (
        <div className="table-defilante">
          <table className="table stacked tableau__projets">
            <caption className="visually-hidden">{t("tableau.projets_en_cours")}</caption>
            <thead>
              <tr>
                {titres.map((titre, i) => (
                  <th key={titre} scope="col" className={i > 3 ? "num" : undefined}>
                    {titre}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {montres.map((p) => (
                <tr
                  key={p.id}
                  data-testid="projet"
                  data-feu={p.feu.couleur}
                >
                  <td data-label={titres[0]}>
                    <Link to="/projets/$id" params={{ id: p.id }} className="detail__lien detail__lien--long">
                      {p.code} — {p.intitule}
                    </Link>
                    <DocumentsDuProjet projet={p} />
                  </td>
                  <td data-label={titres[1]}>{p.entite}</td>
                  <td data-label={titres[2]}>{t(`projet.etape_${p.etape}`)}</td>
                  <td data-label={titres[3]}>
                    <div>
                      <Pastille variante={FEUX[p.feu.couleur]}>{p.feu.mot}</Pastille>
                      {p.feu.raisons.length > 0 && (
                        <ul className="tableau__raisons">
                          {p.feu.raisons.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </td>
                  <td data-label={titres[4]} className="num">
                    <Sommes montants={p.montants} champ="mobilise" vide={t("projet.sans_financement")} />
                  </td>
                  <td data-label={titres[5]} className="num">
                    <Sommes montants={p.montants} champ="decaisse" vide={t("commun.sans_objet")} />
                    {p.montants.length > 0 && <span className="tableau__activites">{depense(p)}</span>}
                    <Progres valeur={p.taux_financier} />
                  </td>
                  <td data-label={titres[6]} className="num">
                    {pourcent(p.taux_physique)}
                    <Progres valeur={p.taux_physique} />
                    <span className="tableau__activites">
                      {t("composante.activites_sur", { finies: p.activites_terminees, total: p.activites })}
                      <span className="visually-hidden"> {t("composante.activites")}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {montres.length < projets.length && (
        <div>
          <Bouton variante="secondaire" onClick={() => definirTout(true)}>
            {t("tableau.tout_afficher", { nombre: projets.length })}
          </Bouton>
        </div>
      )}
    </section>
  );
}

/** Le trait sous un pourcentage déjà écrit : il se compare d'un coup d'œil, il n'ajoute rien à lire. */
export function Progres({ valeur }: { valeur: string | null }) {
  if (valeur === null) return null;
  return (
    <span className="tableau__progres" aria-hidden="true">
      <span style={{ inlineSize: `${Math.max(0, Math.min(100, Number(valeur)))}%` }} />
    </span>
  );
}

/** Barres horizontales, de la plus grande à la plus petite (le serveur les trie), chaque valeur écrite. */
function Barres({ titre, parts, icone }: { titre: string; parts: Part[]; icone: IconName }) {
  const { t } = useTranslation();
  const montant = useMontant();
  const plusGrand = parts.reduce((max, p) => (p.montant !== null && comparer(p.montant, max) > 0 ? p.montant : max), "0");
  // La part de chacun dans l'ensemble ; rien tant qu'un taux manque : le total serait faux.
  const { pourcent } = usePourcent();
  const total = parts.every((p) => p.montant !== null) ? additionner(...parts.map((p) => p.montant!)) : "0";
  return (
    <section className="card">
      <EnteteSection titre={titre} sous={t("tableau.sous_part")} icone={icone} />
      {parts.length === 0 && <p className="muted">{t("tableau.rien_a_repartir")}</p>}
      <ul className="tableau__barres">
        {parts.map((p) => (
          <li key={p.id}>
            <span>{p.nom}</span>
            <span>
              {p.montant === null ? t("projet.taux_manquant") : montant(p.montant, p.devise)}
              {p.montant !== null && !estNul(total) && <span className="muted"> · {pourcent(String(pourcentDe(p.montant, total)))}</span>}
            </span>
            {p.montant !== null && (
              <span className="tableau__jauge" aria-hidden="true">
                <span style={{ inlineSize: `${partDe(p.montant, plusGrand)}%` }} />
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Repartitions({ tableau }: { tableau: Tableau }) {
  const { t } = useTranslation();
  const { donateurs, ministeres, domaines } = tableau.repartitions;
  return (
    <div className="detail__cartes">
      <Barres titre={t("tableau.par_donateur")} parts={donateurs} icone="dons" />
      <Barres titre={t("tableau.par_ministere")} parts={ministeres} icone="administration" />
      <Barres titre={t("tableau.par_domaine")} parts={domaines} icone="besoins" />
    </div>
  );
}

function PlanAnnuel({ tableau }: { tableau: Tableau }) {
  const { t } = useTranslation();
  const montant = useMontant();
  const { pourcent } = usePourcent();
  const { execution, non_approuves: attente } = tableau.ptba;
  const projets = new Map(tableau.projets.map((p) => [p.id, p]));
  const taux = (valeur: string | null) => (valeur === null ? t("commun.sans_objet") : pourcent(valeur));
  const titres = [t("tableau.devise"), t("tableau.budget"), t("tableau.paye"), t("tableau.execution"), t("tableau.realise")];
  return (
    <section className="card detail__zone tableau__section" aria-labelledby="tableau-ptba">
      <EnteteSection
        id="tableau-ptba"
        titre={t("tableau.ptba", { annee: tableau.date.slice(0, 4) })}
        sous={t("tableau.sous_ptba")}
        icone="ptba"
      />
      {execution.length === 0 ? (
        <p className="muted">{t("tableau.aucun_ptba")}</p>
      ) : (
        <div className="table-defilante">
          <table className="table stacked">
            <caption className="visually-hidden">{t("tableau.execution")}</caption>
            <thead>
              <tr>
                {titres.map((titre, i) => (
                  <th key={titre} scope="col" className={i > 0 ? "num" : undefined}>
                    {titre}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {execution.map((e) => (
                <tr key={e.devise} data-testid="execution">
                  <td data-label={titres[0]}>{e.devise}</td>
                  <td data-label={titres[1]} className="num">
                    {montant(e.budget, e.devise)}
                  </td>
                  <td data-label={titres[2]} className="num">
                    {montant(e.paye, e.devise)}
                  </td>
                  <td data-label={titres[3]} className="num">
                    {taux(e.taux_execution)}
                  </td>
                  <td data-label={titres[4]} className="num">
                    {taux(e.realise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {attente.length > 0 && (
        <div>
          <h3 className="titre-section">{t("tableau.non_approuves", { nombre: attente.length })}</h3>
          <ul className="tableau__liste">
            {attente.map((p) => (
              <li key={p.id}>
                <Link to="/ptba" search={{ projet: p.projet_id, annee: p.annee, version: p.version }} className="detail__lien detail__lien--long">
                  {projets.get(p.projet_id)?.code ?? t("tableau.un_projet")}
                </Link>
                <span className="muted">
                  {t("tableau.plan", { annee: p.annee, version: p.version })} · {t(`ptba.etat_${p.statut}`)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
