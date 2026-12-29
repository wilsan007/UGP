import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../api/erreurs";
import { Bouton } from "../ui/Bouton";
import { Chargement } from "../ui/Chargement";
import { Message } from "../ui/Message";
import { Selecteur } from "../ui/Selecteur";
import { ChampDeGabarit, defautChamp, valeurDe, valeurSimple } from "./champs";
import type { ChampGabarit, Valeur } from "./champs";
import type { Enregistrement } from "./Fiche";
import "../formulaire/formulaire.css";
import "./gabarits.css";

/*
 * LE CONTRAT D'UNE ÉDITION. Le gabarit ne connaît aucune route : l'écran lui donne de quoi produire
 * un aperçu et, quand le serveur sait le faire (brique générique : tâche L12-A5), des fichiers.
 */

/** Les critères validés : un texte par champ (code choisi, date AAAA-MM-JJ), un booléen par case. */
export type CriteresEdition = Enregistrement;

/** Un message (une clé de traduction) par critère fautif. */
export type DefautsDeCriteres = Record<string, string>;

export interface PageApercu {
  /** À partir de 1. */
  page: number;
  pages: number;
  /** La page telle qu'elle se lit. Les montants y restent des chaînes jusqu'à leur affichage. */
  contenu: ReactNode;
}

export type FormatEdition = "pdf" | "excel";

export interface FichierEdition {
  /** Le nom proposé à l'enregistrement. */
  nom: string;
  contenu: Blob;
}

export interface ExportEdition {
  format: FormatEdition;
  /** Produit le document ENTIER pour ces critères. Rejette avec le refus du serveur. */
  produire(criteres: CriteresEdition): Promise<FichierEdition>;
}

/** Un raccourci qui renseigne plusieurs critères d'un coup (« 2e trimestre » : période 4 à 6). */
export interface PlageRapide {
  libelle: string;
  valeurs: Record<string, string>;
}

export interface ProprietesEdition {
  titre: string;
  /** Les raccourcis proposés au-dessus des critères, selon la valeur des critères (l'année choisie). */
  plages?: (valeurs: Record<string, Valeur>) => PlageRapide[];
  criteres: ChampGabarit[];
  /** Les valeurs proposées à l'ouverture. */
  initiaux?: CriteresEdition;
  apercu(criteres: CriteresEdition, page: number, signal: AbortSignal): Promise<PageApercu>;
  /** Absent : l'édition ne se télécharge pas, et le dit. */
  exports?: ExportEdition[];
  /**
   * Les critères qui se contredisent, une fois chacun valide : une clé de message par champ fautif
   * (la dernière période qui précède la première). Rien ne part tant que la liste n'est pas vide.
   */
  verifier?: (criteres: CriteresEdition) => DefautsDeCriteres;
  onFermer: () => void;
}

const AGRANDISSEMENTS = [50, 75, 100, 125, 150, 200];

export function enregistrer({ nom, contenu }: FichierEdition) {
  const adresse = URL.createObjectURL(contenu);
  const lien = document.createElement("a");
  lien.href = adresse;
  lien.download = nom;
  lien.click();
  URL.revokeObjectURL(adresse);
}

/** Le champ tel qu'il s'affiche : ses choix ou sa source peuvent dépendre des autres critères. */
function dependant(c: ChampGabarit, valeurs: Record<string, Valeur>): ChampGabarit {
  return {
    ...c,
    ...(c.choixSelon ? { choix: c.choixSelon(valeurs) } : {}),
    ...(c.sourceSelon ? { source: c.sourceSelon(valeurs) } : {}),
  };
}

/** Toute édition de l’UGP : présélection des critères, puis aperçu paginé et téléchargement. */
export function Edition({ titre, plages, criteres, initiaux, apercu, exports = [], verifier, onFermer }: ProprietesEdition) {
  const { t } = useTranslation();
  const id = useId();
  const [valeurs, definirValeurs] = useState<Record<string, Valeur>>(() =>
    Object.fromEntries(criteres.map((c) => [c.nom, valeurDe(c, initiaux?.[c.nom])])),
  );
  const [erreurs, definirErreurs] = useState<Record<string, string>>({});
  /** `null` : on est à la présélection. Le numéro force une lecture fraîche à chaque consultation. */
  const [demande, definirDemande] = useState<{ criteres: CriteresEdition; numero: number } | null>(null);
  const consultations = useRef(0);
  const [page, definirPage] = useState(1);
  const [agrandissement, definirAgrandissement] = useState(100);
  const [refus, definirRefus] = useState<string | null>(null);
  const [telecharge, definirTelecharge] = useState<string | null>(null);
  const [produit, definirProduit] = useState<FormatEdition | null>(null);
  const enCours = useRef(false);
  const saisies = useRef(new Map<string, HTMLInputElement | HTMLSelectElement>());
  const retour = useRef<HTMLDivElement>(null);

  const lecture = useQuery({
    queryKey: ["edition", id, demande, page],
    queryFn: ({ signal }) => apercu((demande as { criteres: CriteresEdition }).criteres, page, signal),
    enabled: demande !== null,
    retry: false,
    gcTime: 0,
  });

  const presentation = demande === null;
  useEffect(() => {
    if (presentation) saisies.current.get(criteres[0]?.nom ?? "")?.focus();
    else retour.current?.querySelector("button")?.focus();
    // On vise au changement de temps, pas quand la page redéclare ses critères.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presentation]);

  function consulter(e: FormEvent) {
    e.preventDefault();
    const trouvees: Record<string, string> = Object.fromEntries(
      criteres.flatMap((c) => {
        const defaut = defautChamp(c, valeurs[c.nom] as Valeur);
        return defaut ? [[c.nom, t(defaut)]] : [];
      }),
    );
    const saisis: CriteresEdition = Object.fromEntries(
      criteres.map((c) => {
        const v = valeurSimple(valeurs[c.nom] as Valeur);
        return [c.nom, typeof v === "string" ? v.trim() : v];
      }),
    );
    // Chaque critère est valide : reste à voir s'ils se contredisent.
    if (verifier && Object.keys(trouvees).length === 0) {
      for (const [nom, cle] of Object.entries(verifier(saisis))) trouvees[nom] = t(cle);
    }
    definirErreurs(trouvees);
    const fautif = criteres.find((c) => trouvees[c.nom]);
    if (fautif) {
      saisies.current.get(fautif.nom)?.focus();
      return;
    }
    consultations.current += 1;
    definirPage(1);
    definirRefus(null);
    definirTelecharge(null);
    definirDemande({ criteres: saisis, numero: consultations.current });
  }

  async function telecharger({ format, produire }: ExportEdition) {
    if (!demande || enCours.current) return;
    enCours.current = true;
    definirProduit(format);
    definirRefus(null);
    definirTelecharge(null);
    try {
      const fichier = await produire(demande.criteres);
      enregistrer(fichier);
      definirTelecharge(t("edition.telecharge", { nom: fichier.nom }));
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      enCours.current = false;
      definirProduit(null);
    }
  }

  function auClavier(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (presentation) onFermer();
    else definirDemande(null);
  }

  const pages = lecture.data?.pages ?? 1;

  return (
    <section className="formulaire edition" aria-labelledby={`${id}-titre`} onKeyDown={auClavier}>
      <h2 id={`${id}-titre`} className="titre-section">
        {titre}
      </h2>
      {presentation ? (
        <form className="edition__criteres" aria-label={t("edition.preselection")} onSubmit={consulter} noValidate>
          {plages && plages(valeurs).length > 0 && (
            <div className="edition__plages" role="group" aria-label={t("edition.plages")}>
              {plages(valeurs).map((plage) => (
                <Bouton
                  key={plage.libelle}
                  variante="discret"
                  onClick={() => {
                    definirValeurs((anciennes) => ({
                      ...anciennes,
                      ...Object.fromEntries(
                        Object.entries(plage.valeurs).map(([nom, v]) => {
                          const champ = criteres.find((c) => c.nom === nom);
                          return [nom, champ ? valeurDe(champ, v) : v];
                        }),
                      ),
                    }));
                    definirErreurs({});
                  }}
                >
                  {plage.libelle}
                </Bouton>
              ))}
            </div>
          )}
          <div className="formulaire__champs">
            {criteres.map((c) => (
              <ChampDeGabarit
                key={c.nom}
                ref={(e) => {
                  if (e) saisies.current.set(c.nom, e);
                  else saisies.current.delete(c.nom);
                }}
                champ={dependant(c, valeurs)}
                valeur={valeurs[c.nom] ?? valeurDe(c, undefined)}
                etat={c.obligatoire ? "obligatoire" : "libre"}
                erreur={erreurs[c.nom]}
                onChange={(v) => {
                  definirValeurs((anciennes) => ({ ...anciennes, [c.nom]: v }));
                  definirErreurs((anciennes) => Object.fromEntries(Object.entries(anciennes).filter(([n]) => n !== c.nom)));
                }}
              />
            ))}
          </div>
          <div className="formulaire__actions">
            <Bouton type="submit">{t("edition.consulter")}</Bouton>
            <Bouton variante="discret" onClick={onFermer}>
              {t("commun.fermer")}
            </Bouton>
          </div>
        </form>
      ) : (
        <>
          <div className="formulaire__actions" role="group" aria-label={t("edition.outils")}>
            <div ref={retour}>
              <Bouton variante="secondaire" onClick={() => definirDemande(null)}>
                {t("edition.criteres")}
              </Bouton>
            </div>
            <Bouton variante="secondaire" disabled={page <= 1} onClick={() => definirPage(page - 1)}>
              {t("liste.precedente")}
            </Bouton>
            <span role="status">{t("liste.page", { page, pages })}</span>
            <Bouton variante="secondaire" disabled={page >= pages} onClick={() => definirPage(page + 1)}>
              {t("liste.suivante")}
            </Bouton>
            <Selecteur
              etiquette={t("edition.agrandissement")}
              valeur={String(agrandissement)}
              options={AGRANDISSEMENTS.map((n) => ({ valeur: String(n), libelle: t("edition.pourcent", { nombre: n }) }))}
              onChange={(v) => definirAgrandissement(Number(v))}
            />
            {exports.map((x) => (
              <Bouton key={x.format} aria-busy={produit === x.format || undefined} onClick={() => void telecharger(x)}>
                {t(`edition.telecharger_${x.format}`)}
              </Bouton>
            ))}
            <Bouton variante="discret" onClick={onFermer}>
              {t("commun.fermer")}
            </Bouton>
          </div>
          {exports.length === 0 && <p className="champ__aide">{t("edition.sans_export")}</p>}
          {refus && <Message variante="danger">{refus}</Message>}
          <p role="status" className="formulaire__serie">
            {telecharge}
          </p>
          <div className="edition__apercu" role="region" aria-label={t("edition.apercu")} tabIndex={0}>
            <div data-agrandissement={agrandissement} style={{ zoom: agrandissement / 100 }}>
              {lecture.data?.contenu}
            </div>
          </div>
          {lecture.isPending && <Chargement />}
          {lecture.error && (
            <>
              <Message variante="danger">{messageErreur(lecture.error, t)}</Message>
              <div>
                <Bouton variante="secondaire" onClick={() => void lecture.refetch()}>
                  {t("commun.reessayer")}
                </Bouton>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
