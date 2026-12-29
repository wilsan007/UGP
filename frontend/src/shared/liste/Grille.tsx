import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { telechargerFichier } from "../api/telecharger";
import { Bouton } from "../ui/Bouton";
import { Message } from "../ui/Message";
import { Selecteur } from "../ui/Selecteur";
import type { OptionSelecteur } from "../ui/Selecteur";
import { Squelette } from "../ui/Squelette";
import { useLargeurs } from "./largeurs";
import { useColonnesMasquees } from "./colonnes";
import { Poignee } from "./Poignee";
import { adresseExport, avecFiltre, FILTRE_PREFIXE, filtresActifs, PAR_PAGE, parametresListe, Q_MAX, sansFiltres } from "./recherche";
import type { PageListe, RechercheListe } from "./recherche";
import "./liste.css";

export interface ColonneGrille<T> {
  cle: string;
  titre: string;
  cellule: (element: T) => ReactNode;
  /** Un montant s'aligne à droite et ne se coupe jamais. */
  montant?: boolean;
  /** Quand le serveur sait trier sur `cle` : le sens qu'il applique (il n'en offre qu'un par colonne). */
  tri?: "croissant" | "decroissant";
}

export type ChangerRecherche = (changer: (ancienne: RechercheListe) => RechercheListe) => void;

/** Un filtre de colonne : une liste fermée, choisie par l'écran ; le serveur la valide aussi. */
export interface FiltreGrille {
  cle: string;
  titre: string;
  options: OptionSelecteur[];
}

/** Regrouper les lignes d'une page : le ministère, l'étape… — le groupe d'une ligne donne son titre. */
export interface GroupeGrille<T> {
  cle: string;
  titre: string;
  valeur: (element: T) => string;
}

interface Props<T> {
  /** Le nom de la liste, lu par les lecteurs d'écran. */
  legende: string;
  /** Le chemin de l'API ; il peut porter un critère fixe (`/documents?don=…`). */
  chemin: string;
  colonnes: ColonneGrille<T>[];
  identifiant: (element: T) => string;
  recherche: RechercheListe;
  onRecherche: ChangerRecherche;
  /** Ce que la recherche parcourt (« Code ou intitulé »). */
  chercher?: string | undefined;
  /** Les filtres de colonne : `filtre.<cle>=valeur` dans l'adresse, la demande et le classeur. */
  filtres?: FiltreGrille[] | undefined;
  /** Les regroupements proposés (`?groupe=<cle>`) : chaque groupe s'ouvre et se ferme. */
  groupes?: GroupeGrille<T>[] | undefined;
  /** Laisser cocher les colonnes à montrer (le choix reste dans ce navigateur). */
  colonnesAuChoix?: boolean | undefined;
  /** Une phrase et l'action suivante, quand la liste est vide sans qu'on ait rien cherché. */
  vide: string;
  /** Le chemin du classeur Excel ; absent : cette liste ne s'exporte pas. */
  exportation?: string;
  /** Les actions par ligne (dernière colonne) ; absent : pas de colonne. */
  actions?: ((element: T) => ReactNode) | undefined;
  /** Une autre façon de montrer la page (une frise) ; la recherche, le tri et les pages restent. */
  rendu?: ((lignes: T[]) => ReactNode) | undefined;
}

const ATTENTE = 300;

/** Le champ de recherche : il n'envoie qu'une fois la frappe posée, et suit l'adresse si elle change ailleurs. */
function Chercher({ etiquette, valeur, onChange }: { etiquette: string; valeur: string; onChange: (q: string) => void }) {
  const id = useId();
  const [texte, definirTexte] = useState(valeur);
  const [connue, definirConnue] = useState(valeur);
  if (valeur !== connue) {
    definirConnue(valeur);
    // Le retour de ce qu'on vient d'envoyer n'écrase pas la suite de la frappe.
    if (valeur !== texte.trim()) definirTexte(valeur);
  }
  useEffect(() => {
    if (texte.trim() === valeur) return;
    const minuterie = setTimeout(() => onChange(texte.trim()), ATTENTE);
    return () => clearTimeout(minuterie);
  }, [texte, valeur, onChange]);
  return (
    <div className="champ liste__chercher">
      <label className="champ__etiquette" htmlFor={id}>
        {etiquette}
      </label>
      <input
        id={id}
        type="search"
        className="champ__saisie"
        autoComplete="off"
        maxLength={Q_MAX}
        value={texte}
        onChange={(e) => definirTexte(e.target.value)}
      />
    </div>
  );
}

/**
 * Le contenu d'une cellule dont la colonne a une largeur réglée : le texte passe à la ligne. Un
 * montant, lui, ne se coupe ni ne se replie jamais : sa colonne ne descend pas sous le chiffre.
 */
function Boite({ largeur, entier = false, children }: { largeur: number | undefined; entier?: boolean | undefined; children: ReactNode }) {
  if (largeur === undefined) return children;
  const taille = `${largeur}px`;
  return (
    <div className="liste__boite" style={entier ? { minInlineSize: taille } : { inlineSize: taille }}>
      {children}
    </div>
  );
}

/** Les lignes d'une page, rangées par groupe (le libellé du groupe sert de clé), groupes triés. */
function grouperPar<T>(lignes: T[], valeur: (element: T) => string): [string, T[]][] {
  const groupes = new Map<string, T[]>();
  for (const ligne of lignes) groupes.set(valeur(ligne), [...(groupes.get(valeur(ligne)) ?? []), ligne]);
  return [...groupes.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

interface TableauProps<T> {
  legende: string;
  lignes: T[];
  colonnes: ColonneGrille<T>[];
  largeurs: Record<string, number>;
  regler: (colonne: string, largeur: number | null) => void;
  reglee: boolean;
  tri: string | undefined;
  trier: (cle: string | undefined) => void;
  identifiant: (element: T) => string;
  actions?: ((element: T) => ReactNode) | undefined;
}

/** Le tableau d'une page — montré seul, ou dans chaque groupe. */
function Tableau<T>({ legende, lignes, colonnes, largeurs, regler, reglee, tri, trier, identifiant, actions }: TableauProps<T>) {
  const { t } = useTranslation();
  return (
    <div className="table-defilante">
      <table className={reglee ? "table stacked liste__table liste__table--reglee" : "table stacked liste__table"}>
        <caption className="visually-hidden">{legende}</caption>
        <thead>
          <tr>
            {colonnes.map((c) => (
              // `aria-label` : le nom de la colonne seul, sans celui de la poignée qu'elle contient.
              <th
                key={c.cle}
                scope="col"
                aria-label={c.titre}
                className={c.montant ? "num" : undefined}
                {...(c.cle === tri ? { "aria-sort": c.tri === "croissant" ? ("ascending" as const) : ("descending" as const) } : {})}
              >
                <Boite largeur={largeurs[c.cle]}>
                  {c.tri ? (
                    // Un second clic revient à l'ordre naturel de la liste.
                    <button type="button" className="liste__tri" onClick={() => trier(c.cle === tri ? undefined : c.cle)}>
                      {c.titre}
                      <span aria-hidden="true">{c.cle !== tri ? "" : c.tri === "croissant" ? " ▲" : " ▼"}</span>
                    </button>
                  ) : (
                    c.titre
                  )}
                </Boite>
                <Poignee colonne={c.titre} largeur={largeurs[c.cle]} onRegler={(l) => regler(c.cle, l)} />
              </th>
            ))}
            {actions && (
              <th scope="col">
                <span className="visually-hidden">{t("liste.actions")}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {lignes.map((element) => (
            <tr key={identifiant(element)} data-testid="ligne">
              {colonnes.map((c) => (
                <td key={c.cle} data-label={c.titre} className={c.montant ? "num" : undefined}>
                  <Boite largeur={largeurs[c.cle]} entier={c.montant}>
                    {c.cellule(element)}
                  </Boite>
                </td>
              ))}
              {actions && <td className="liste__actions">{actions(element)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * La liste de l’UGP : pages de 50, recherche et tri faits par le serveur (plan, §8.1) ; largeur des
 * colonnes réglable et mémorisée ; colonnes au choix ; regroupement par ministère ou étape ; une
 * carte par ligne sur un téléphone.
 */
export function Grille<T>({ legende, chemin, colonnes, identifiant, recherche, onRecherche, chercher, filtres = [], groupes = [], colonnesAuChoix = false, vide, exportation, actions, rendu }: Props<T>) {
  const { t } = useTranslation();
  const { largeurs, regler, retablir } = useLargeurs(chemin.split("?")[0] ?? chemin);
  const { masquees, basculer, toutMontrer } = useColonnesMasquees(chemin.split("?")[0] ?? chemin);
  // Toutes masquées : on montre tout plutôt qu'un tableau sans colonne.
  const visibles = colonnes.filter((c) => !masquees.includes(c.cle));
  const montrees = visibles.length > 0 ? visibles : colonnes;
  const reglee = montrees.some((c) => largeurs[c.cle] !== undefined);
  const groupe = groupes.find((g) => g.cle === recherche.groupe) ?? null;
  // Un tri que la liste n'offre pas (adresse retouchée) vaut l'ordre naturel, pas un refus du serveur.
  const triables = colonnes.filter((c) => c.tri);
  const tri = triables.find((c) => c.cle === recherche.tri)?.cle;
  const demande = parametresListe({ ...recherche, tri });
  const { data, error, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ["liste", chemin, demande],
    queryFn: ({ signal }): Promise<PageListe<T>> => appeler(`${chemin}${chemin.includes("?") ? "&" : "?"}${demande}`, { signal }),
    // Pendant qu'une page arrive, la précédente reste lisible, mais jamais celle d'une AUTRE liste.
    placeholderData: (precedente, requete) => (requete?.queryKey[1] === chemin ? precedente : undefined),
  });
  const page = recherche.page ?? 1;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAR_PAGE)) : 1;

  const derniere = data && !isPlaceholderData && page > pages ? pages : null;
  useEffect(() => {
    if (derniere !== null) onRecherche((r) => ({ ...r, page: derniere > 1 ? derniere : undefined }));
  }, [derniere, onRecherche]);

  // Changer de critère ramène à la première page.
  const poserQ = useCallback((q: string) => onRecherche((r) => ({ ...r, q: q || undefined, page: undefined })), [onRecherche]);
  const trier = (cle: string | undefined) => onRecherche((r) => ({ ...r, tri: cle, page: undefined }));
  const aller = (n: number) => onRecherche((r) => ({ ...r, page: n > 1 ? n : undefined }));

  const [envoi, definirEnvoi] = useState(false);
  const [refus, definirRefus] = useState<string | null>(null);
  async function exporter(adresse: string) {
    definirEnvoi(true);
    definirRefus(null);
    try {
      await telechargerFichier(adresseExport(adresse, recherche));
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      definirEnvoi(false);
    }
  }

  return (
    <div className="liste">
      <div className="liste__outils">
        {chercher !== undefined && <Chercher etiquette={chercher} valeur={recherche.q ?? ""} onChange={poserQ} />}
        {filtres.map((filtre) => (
          <Selecteur
            key={filtre.cle}
            etiquette={filtre.titre}
            valeur={recherche[`${FILTRE_PREFIXE}${filtre.cle}`] ?? ""}
            options={[{ valeur: "", libelle: t("liste.tous") }, ...filtre.options]}
            onChange={(valeur) => onRecherche((r) => avecFiltre(r, filtre.cle, valeur))}
          />
        ))}
        {filtres.length > 0 && filtresActifs(recherche).length > 0 && (
          <Bouton variante="discret" onClick={() => onRecherche(sansFiltres)}>
            {t("liste.effacer_filtres")}
          </Bouton>
        )}
        {groupes.length > 0 && !rendu && (
          <Selecteur
            etiquette={t("liste.regrouper")}
            valeur={groupe?.cle ?? ""}
            options={[{ valeur: "", libelle: t("liste.groupe_aucun") }, ...groupes.map((g) => ({ valeur: g.cle, libelle: g.titre }))]}
            onChange={(cle) => onRecherche((r) => ({ ...r, groupe: cle || undefined, page: undefined }))}
          />
        )}
        {colonnesAuChoix && !rendu && colonnes.length > 2 && (
          <details className="liste__colonnes">
            <summary className="liste__colonnes-bouton">{t("liste.colonnes")}</summary>
            <fieldset className="liste__colonnes-liste">
              <legend className="visually-hidden">{t("liste.colonnes")}</legend>
              {colonnes.map((c) => {
                const montree = montrees.includes(c);
                return (
                  <label key={c.cle} className="liste__colonne">
                    <input
                      type="checkbox"
                      checked={montree}
                      disabled={montree && montrees.length === 1}
                      onChange={() => basculer(c.cle)}
                    />
                    {c.titre}
                  </label>
                );
              })}
              {montrees.length < colonnes.length && (
                <Bouton variante="discret" onClick={toutMontrer}>
                  {t("liste.colonnes_toutes")}
                </Bouton>
              )}
            </fieldset>
          </details>
        )}
        {triables.length > 0 && (
          // Sur un téléphone les en-têtes disparaissent : c'est le seul moyen de trier.
          <div className={rendu ? undefined : "liste__tri-telephone"}>
            <Selecteur
              etiquette={t("liste.trier")}
              valeur={tri ?? ""}
              options={[{ valeur: "", libelle: t("liste.tri_naturel") }, ...triables.map((c) => ({ valeur: c.cle, libelle: c.titre }))]}
              onChange={(cle) => trier(cle || undefined)}
            />
          </div>
        )}
        {reglee && !rendu && (
          <Bouton variante="discret" onClick={retablir}>
            {t("liste.retablir_largeurs")}
          </Bouton>
        )}
        {exportation && data && !error && data.total > 0 && (
          <Bouton
            variante="discret"
            aria-label={t("liste.exporter_xlsx_de", { liste: legende })}
            aria-busy={envoi || undefined}
            onClick={() => void exporter(exportation)}
          >
            {t("liste.exporter_xlsx")}
          </Bouton>
        )}
      </div>
      {refus && <Message variante="danger">{refus}</Message>}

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
      ) : data.total === 0 ? (
        <div className="empty">
          <p role="status">
            {recherche.q ? t("liste.rien_trouve", { q: recherche.q }) : filtresActifs(recherche).length > 0 ? t("liste.rien_filtre") : vide}
          </p>
          {recherche.q && (
            <Bouton variante="secondaire" onClick={() => poserQ("")}>
              {t("liste.effacer_recherche")}
            </Bouton>
          )}
          {filtresActifs(recherche).length > 0 && (
            <Bouton variante="secondaire" onClick={() => onRecherche(sansFiltres)}>
              {t("liste.effacer_filtres")}
            </Bouton>
          )}
        </div>
      ) : (
        <>
          {rendu ? (
            <div aria-busy={isFetching}>{rendu(data.lignes)}</div>
          ) : groupe ? (
            <div className="liste__groupes" aria-busy={isFetching}>
              {grouperPar(data.lignes, groupe.valeur).map(([titre, lignes]) => (
                <details key={titre} className="liste__groupe" open>
                  <summary className="liste__groupe-resume">
                    {titre} <span className="muted">{t("liste.groupe_nombre", { count: lignes.length })}</span>
                  </summary>
                  <Tableau
                    legende={t("liste.groupe_table", { liste: legende, groupe: titre })}
                    lignes={lignes}
                    colonnes={montrees}
                    largeurs={largeurs}
                    regler={regler}
                    reglee={reglee}
                    tri={tri}
                    trier={trier}
                    identifiant={identifiant}
                    actions={actions}
                  />
                </details>
              ))}
            </div>
          ) : (
            <div aria-busy={isFetching}>
              <Tableau
                legende={legende}
                lignes={data.lignes}
                colonnes={montrees}
                largeurs={largeurs}
                regler={regler}
                reglee={reglee}
                tri={tri}
                trier={trier}
                identifiant={identifiant}
                actions={actions}
              />
            </div>
          )}
          <nav className="liste__pages" aria-label={t("liste.pagination", { liste: legende })}>
            <span role="status">{t("liste.total", { nombre: data.total })}</span>
            {pages > 1 && (
              <>
                <Bouton variante="secondaire" disabled={page <= 1} onClick={() => aller(page - 1)}>
                  {t("liste.precedente")}
                </Bouton>
                <span>{t("liste.page", { page: Math.min(page, pages), pages })}</span>
                <Bouton variante="secondaire" disabled={page >= pages} onClick={() => aller(page + 1)}>
                  {t("liste.suivante")}
                </Bouton>
              </>
            )}
          </nav>
        </>
      )}
    </div>
  );
}
