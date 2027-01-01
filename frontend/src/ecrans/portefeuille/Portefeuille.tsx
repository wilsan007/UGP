import { useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { telechargerFichier } from "../../shared/api/telecharger";
import { afficherDate } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { estNul, pourcentDe, pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Squelette } from "../../shared/ui/Squelette";
import type { Piece } from "../documents/Pieces";
import { VuesFinancement } from "../dossiers/VuesFinancement";
import { usePourcent } from "../projets/Etats";
import { Anneau, CaseChiffre, Progres } from "../tableau/Synthese";
import { useMontant } from "../tableau/TroisTemps";
import type { DonDuPip, DonneesPortefeuille, Groupe, Montants } from "./donnees";
import { useCompletePortefeuille, usePortefeuille } from "./donnees";
import "../../shared/gabarits/detail.css";
import "../../shared/liste/liste.css";
import "../tableau/tableau.css";
import "./portefeuille.css";

/** Les dons d'un PIP, avec les mots, les cases et les anneaux du tableau de bord : le même écran pour tout tenant. */
export function Portefeuille() {
  const { t } = useTranslation();
  const { data, error, refetch } = usePortefeuille();
  return (
    <>
      <PageEntete titre={t("portefeuille.titre")} intro={t("portefeuille.intro")} />
      <VuesFinancement />
      {error ? (
        <>
          <Message variante="danger">{messageErreur(error, t)}</Message>
          <div>
            <Bouton variante="secondaire" onClick={() => void refetch()}>
              {t("commun.reessayer")}
            </Bouton>
          </div>
        </>
      ) : !data ? (
        <Squelette />
      ) : data.source === null ? (
        <>
          <section className="card empty">
            <p role="status">{t("portefeuille.vide")}</p>
          </section>
          <Fichiers pieces={data.documents} source={null} />
        </>
      ) : (
        <>
          <Chiffres donnees={data} />
          <SansDecaissement donnees={data} />
          <Groupes titre={t("tableau.par_donateur")} entete={t("don.donateur")} groupes={data.par_donateur} donnees={data} />
          <Groupes titre={t("tableau.par_domaine")} entete={t("tableau.domaine")} groupes={data.par_domaine} donnees={data} />
          <Dons dons={data.dons} donnees={data} />
          <Fichiers pieces={data.documents} source={data.source} />
        </>
      )}
    </>
  );
}

function Fichiers({ pieces, source }: { pieces: Piece[]; source: string | null }) {
  const { t } = useTranslation();
  const [refus, definirRefus] = useState<string | null>(null);
  if (pieces.length === 0) return null;
  async function telecharger(piece: Piece) {
    definirRefus(null);
    try {
      await telechargerFichier(`/documents/${piece.id}`, piece.nom);
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    }
  }
  return (
    <section className="card" aria-labelledby="portefeuille-documents">
      <h2 id="portefeuille-documents" className="detail__titre">
        {t("document.titre")}
      </h2>
      {refus && <Message variante="danger">{refus}</Message>}
      <ul className="portefeuille__fichiers">
        {pieces.map((p) => (
          <li key={p.id}>
            <span className="portefeuille__nom">
              {p.nom}
              {p.id === source && <span className="muted"> · {t("portefeuille.source")}</span>}
            </span>
            <Bouton variante="discret" aria-label={t("document.telecharger_nom", { nom: p.nom })} onClick={() => void telecharger(p)}>
              {t("document.telecharger")}
            </Bouton>
          </li>
        ))}
      </ul>
    </section>
  );
}

const part = (valeur: string, base: string) => (estNul(base) ? null : pourcentDe(valeur, base));

/** Les cases du tableau de bord, chacune rapportée au montant accordé. */
function Chiffres({ donnees: { total, devise, annees } }: { donnees: DonneesPortefeuille }) {
  const { t } = useTranslation();
  const montant = useMontant();
  const cases = [
    { cle: "accorde", nom: t("tableau.accorde"), icone: "dons" },
    { cle: "depense", nom: t("portefeuille.depense", { annees: annees.depense.join(", ") }), icone: "decaissements" },
    { cle: "prevu", nom: t("portefeuille.prevu", { annees: annees.prevu.join(", ") }), icone: "clock" },
    { cle: "reste", nom: t("portefeuille.reste"), icone: "besoins" },
  ] as const;
  return (
    <section aria-labelledby="pip-montants" className="detail__zone">
      <h2 id="pip-montants" className="visually-hidden">
        {t("portefeuille.chiffres")}
      </h2>
      <div className="tableau__chiffres">
        {cases.map(({ cle, nom, icone }) => (
          <CaseChiffre
            key={cle}
            cle={cle}
            nom={nom}
            icone={icone}
            part={cle === "accorde" ? null : part(total[cle], total.accorde)}
            legende={t("tableau.part_accorde")}
          >
            <ul className="tableau__montants">
              <li>{montant(total[cle], devise)}</li>
            </ul>
            {cle === "accorde" && <p className="tableau__total">{t("portefeuille.nombre", { count: total.nombre })}</p>}
          </CaseChiffre>
        ))}
      </div>
    </section>
  );
}

/** Combien de dons n'ont rien décaissé, et ce qu'ils pèsent dans l'accordé. */
function SansDecaissement({ donnees: { total, devise } }: { donnees: DonneesPortefeuille }) {
  const { t } = useTranslation();
  const montant = useMontant();
  const nombre = part(String(total.sans_decaissement), String(total.nombre));
  const argent = part(total.montant_sans_decaissement, total.accorde);
  return (
    <section aria-labelledby="pip-parts" className="detail__zone">
      <h2 id="pip-parts" className="visually-hidden">
        {t("portefeuille.parts")}
      </h2>
      <div className="tableau__taux">
        <div className="card tableau__taux-carte">
          <h3 className="tableau__nom">{t("portefeuille.sans_decaissement")}</h3>
          {nombre !== null && (
            <Anneau part={nombre} legende={t("portefeuille.sans_decaissement_aide", { count: total.sans_decaissement, total: total.nombre })} />
          )}
        </div>
        <div className="card tableau__taux-carte">
          <h3 className="tableau__nom">{t("portefeuille.sans_decaissement_montant")}</h3>
          <p>{montant(total.montant_sans_decaissement, devise)}</p>
          {argent !== null && <Anneau part={argent} legende={t("tableau.part_accorde")} />}
        </div>
      </div>
    </section>
  );
}

const COLONNES = ["accorde", "depense", "prevu", "reste"] as const;

/** Les quatre montants d'une ligne, chacun avec son pourcentage : l'accordé du total, les autres de l'accordé. */
function useColonnes({ devise, total }: DonneesPortefeuille) {
  const { t } = useTranslation();
  const montant = useMontant();
  const { pourcent } = usePourcent();
  const titres = [t("tableau.accorde"), t("portefeuille.depense_court"), t("portefeuille.prevu_court"), t("portefeuille.reste")];
  const cellules = (ligne: Montants) =>
    COLONNES.map((cle, i) => {
      const taux = part(ligne[cle], cle === "accorde" ? total.accorde : ligne.accorde);
      const ecrit = taux === null ? null : pourcent(String(taux));
      return (
        <td key={cle} data-label={titres[i]} className="num">
          {montant(ligne[cle], devise)}
          {ecrit !== null && (
            <span className="tableau__activites">{cle === "accorde" ? t("portefeuille.part_total", { part: ecrit }) : ecrit}</span>
          )}
          {cle === "depense" && taux !== null && <Progres valeur={String(taux)} />}
        </td>
      );
    });
  return { titres, cellules };
}

function Entetes({ titres, texte }: { titres: string[]; texte: number }) {
  return (
    <thead>
      <tr>
        {titres.map((titre, i) => (
          <th key={titre} scope="col" className={i >= texte ? "num" : undefined}>
            {titre}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Groupes({ titre, entete, groupes, donnees }: { titre: string; entete: string; groupes: Groupe[]; donnees: DonneesPortefeuille }) {
  const { t } = useTranslation();
  const { titres, cellules } = useColonnes(donnees);
  const nombre = t("portefeuille.nombre_dons");
  return (
    <section className="card detail__zone tableau__section">
      <h2 className="detail__titre">{titre}</h2>
      <div className="table-defilante">
        <table className="table stacked">
          <caption className="visually-hidden">{titre}</caption>
          <Entetes titres={[entete, nombre, ...titres]} texte={1} />
          <tbody>
            {groupes.map((g) => (
              <tr key={g.nom} data-testid="groupe">
                <td data-label={entete}>{g.nom}</td>
                <td data-label={nombre} className="num">
                  {g.nombre}
                </td>
                {cellules(g)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Un champ du complément, vide dans le formulaire tant qu'on ne le sait pas. */
function Complement({ don, devise, onFermer, onEnregistre }: { don: DonDuPip; devise: string; onFermer: () => void; onEnregistre: () => void }) {
  const { t, i18n } = useTranslation();
  return (
    <Formulaire
      key={don.id}
      titre={t("portefeuille.completer_de", { intitule: don.intitule })}
      intro={t("portefeuille.completer_intro")}
      chemin={`/portefeuille/${don.id}`}
      methode="PATCH"
      champs={[
        { nom: "date_debut", etiquette: t("don.debut"), genre: "date" },
        { nom: "date_fin", etiquette: t("don.fin"), genre: "date" },
        { nom: "ugp", etiquette: t("don.ugp"), genre: "texte", maximum: 200, videVaut: "" },
        { nom: "agence_execution", etiquette: t("don.agence_execution"), genre: "texte", maximum: 200, videVaut: "" },
        { nom: "decaisse_cumule", etiquette: t("portefeuille.cumul_en", { devise }), genre: "montant", aide: t("portefeuille.cumul_aide") },
      ]}
      initiales={{
        date_debut: don.date_debut ?? "",
        date_fin: don.date_fin ?? "",
        ugp: don.ugp,
        agence_execution: don.agence_execution,
        decaisse_cumule: don.decaisse_cumule === null ? "" : pourSaisie(don.decaisse_cumule, i18n.language),
      }}
      onEnregistre={onEnregistre}
      onFermer={onFermer}
    />
  );
}

function Dons({ dons, donnees }: { dons: DonDuPip[]; donnees: DonneesPortefeuille }) {
  const { t, i18n } = useTranslation();
  const montant = useMontant();
  const { pourcent } = usePourcent();
  const { titres, cellules } = useColonnes(donnees);
  const complete = useCompletePortefeuille();
  const { zone, ...saisie } = useSaisie<DonDuPip>();
  const inconnu = <span className="muted">{t("commun.non_renseigne")}</span>;
  const textes: { titre: string; cellule: (d: DonDuPip) => ReactNode }[] = [
    { titre: t("don.donateur"), cellule: (d) => d.donateur },
    { titre: t("tableau.domaine"), cellule: (d) => d.domaine },
    { titre: t("don.ugp"), cellule: (d) => d.ugp || inconnu },
    { titre: t("don.agence_execution"), cellule: (d) => d.agence_execution || inconnu },
    { titre: t("don.debut"), cellule: (d) => (d.date_debut ? afficherDate(d.date_debut, i18n.language) : inconnu) },
    { titre: t("don.fin"), cellule: (d) => (d.date_fin ? afficherDate(d.date_fin, i18n.language) : inconnu) },
  ];
  const cumul = t("portefeuille.cumul");
  return (
    <section className="card detail__zone tableau__section">
      <h2 className="detail__titre">{t("don.titre")}</h2>
      <p className="muted">{t("portefeuille.regle_reste")}</p>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {saisie.ouverte && (
          <Complement
            don={saisie.ouverte}
            devise={donnees.devise}
            onFermer={saisie.fermer}
            onEnregistre={() => saisie.reussir(t("portefeuille.complete", { intitule: saisie.ouverte?.intitule }))}
          />
        )}
      </div>
      <div className="table-defilante">
        <table className="table stacked portefeuille__dons">
          <caption className="visually-hidden">{t("don.titre")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("don.intitule")}</th>
              {textes.map((c) => (
                <th key={c.titre} scope="col">
                  {c.titre}
                </th>
              ))}
              {[...titres, cumul].map((titre) => (
                <th key={titre} scope="col" className="num">
                  {titre}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dons.map((d) => (
              <tr key={d.id} data-testid="don">
                <td data-label={t("don.intitule")} className="portefeuille__intitule">
                  {d.intitule}
                  {d.reste === d.accorde && <span className="tableau__activites">{t("portefeuille.aucun_decaissement")}</span>}
                  {d.a_verifier && (
                    <span className="portefeuille__doute">
                      {t("portefeuille.a_verifier")} {d.a_verifier}
                    </span>
                  )}
                  {complete && (
                    <span>
                      <Bouton variante="discret" aria-label={t("portefeuille.completer_de", { intitule: d.intitule })} onClick={() => saisie.ouvrir(d)}>
                        {t("portefeuille.completer")}
                      </Bouton>
                    </span>
                  )}
                </td>
                {textes.map((c) => (
                  <td key={c.titre} data-label={c.titre}>
                    {c.cellule(d)}
                  </td>
                ))}
                {cellules(d)}
                <td data-label={cumul} className="num">
                  {d.decaisse_cumule === null ? (
                    inconnu
                  ) : (
                    <>
                      {montant(d.decaisse_cumule, donnees.devise)}
                      <span className="tableau__activites">{pourcent(String(pourcentDe(d.decaisse_cumule, d.accorde)))}</span>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
