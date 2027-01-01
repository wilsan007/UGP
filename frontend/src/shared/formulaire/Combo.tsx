import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, Ref } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../api/client";
import { messageErreur } from "../api/erreurs";
import type { PageListe } from "../liste/recherche";
import { aplatir, LIMITE, useArbre } from "./arbre";
import type { Ligne } from "./arbre";
import "./formulaire.css";

export interface Option {
  /** Identifiant technique, lorsque le serveur l'expose en plus du code métier. */
  id?: string;
  code: string;
  libelle: string;
}

/** Ce qui est écrit dans le champ, et le choix qu'il désigne (`null` tant qu'il n'y en a pas). */
export interface SaisieCombo {
  texte: string;
  choix: Option | null;
}

export interface SourceCombo {
  /** Chemin de l'API qui accepte `?q=` et rend une page de 50 lignes. */
  chemin: string;
  option: (element: never) => Option;
  /**
   * Une liste hiérarchique (domaines, entités) : à l'ouverture, ses racines
   * seulement ; on déplie d'un clic. Lue en entier une fois (`chemin` sans filtre : les parents
   * doivent y être), la frappe d'un texte repasse par la recherche du serveur.
   */
  arbre?: {
    chemin: string;
    parent: (element: never) => string | null;
    /** Un total (une branche qui n'est pas une valeur) se déplie mais ne se choisit pas, quand la source l'exige. */
    selectionnable?: (element: never) => boolean;
  };
}

/** Un identifiant technique (un compte utilisateur) ne s'écrit jamais à l'écran. */
export const IDENTIFIANT_TECHNIQUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const intitule = (o: Option) => (IDENTIFIANT_TECHNIQUE.test(o.code) ? o.libelle : `${o.code} — ${o.libelle}`);

const ATTENTE = 200;
const PROPOSITIONS = 10;

/** Choisit-on la première proposition (touche Entrée) ou seulement le code exact (on quitte) ? */
type Reprise = "premier" | "exact" | null;

const trouver = (options: Option[], texte: string, reprise: Reprise) =>
  options.find((o) => o.code === texte.trim()) ?? (reprise === "premier" ? options[0] : undefined);

/**
 * La recherche d'imputation : on tape le début d'un code ou un morceau de libellé, on choisit aux
 * flèches. Alt + flèche vers le bas ouvre la liste sans rien taper. Aucun choix n'est inventé.
 *
 * `parcourir` : la liste s'ouvre aussi d'un clic, sans rien taper, et montre la page
 * entière (une plage se choisit dans la liste, elle ne se devine pas).
 */
export function Combo({
  etiquette,
  source,
  valeur,
  onChange,
  erreur,
  aide,
  lectureSeule,
  parcourir: parcourirDemande,
  placeholder,
  ref,
}: {
  etiquette: string;
  source: SourceCombo;
  valeur: SaisieCombo;
  onChange: (valeur: SaisieCombo) => void;
  erreur?: string | undefined;
  aide?: string | undefined;
  lectureSeule?: boolean;
  parcourir?: boolean;
  /** Ce que veut dire un champ laissé vide (« depuis le début »). */
  placeholder?: string | undefined;
  ref?: Ref<HTMLInputElement>;
}) {
  const { t } = useTranslation();
  // Une liste hiérarchique s'ouvre toujours d'un clic : tout écran, partout, se comporte pareil.
  const parcourir = parcourirDemande ?? source.arbre !== undefined;
  const id = useId();
  const [ouvert, definirOuvert] = useState(false);
  const [actif, definirActif] = useState(0);
  const client = useQueryClient();
  // La recherche dont on attend les résultats pour choisir ; toute nouvelle frappe l'annule.
  const attendue = useRef<{ texte: string; reprise: Reprise } | null>(null);
  const demande = valeur.choix ? "" : valeur.texte.trim();
  const [cherche, definirCherche] = useState(demande);
  useEffect(() => {
    const minuterie = setTimeout(() => definirCherche(demande), demande ? ATTENTE : 0);
    return () => clearTimeout(minuterie);
  }, [demande]);

  const requete = (texte: string) => ({
    queryKey: ["recherche", source.chemin, texte],
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<PageListe<never>> => {
      const parametres = new URLSearchParams(texte ? { q: texte } : {});
      // Le chemin peut déjà porter des critères fixes (projets actifs).
      const jointure = source.chemin.includes("?") ? "&" : "?";
      return appeler(texte ? `${source.chemin}${jointure}${parametres.toString()}` : source.chemin, { signal });
    },
  });
  // Sans texte, une liste hiérarchique s'ouvre en arbre : classes d'abord, le reste d'un clic.
  const enArbre = parcourir && source.arbre !== undefined && demande === "";
  const [ouverts, definirOuverts] = useState<ReadonlySet<string>>(new Set());
  const [entiers, definirEntiers] = useState<ReadonlySet<string>>(new Set());
  const arbre = useArbre(source, ouvert && enArbre);
  const { data, error: erreurRecherche } = useQuery({ ...requete(cherche), enabled: ouvert && !enArbre });
  const error = enArbre ? arbre.error : erreurRecherche;
  // Les résultats d'une frappe précédente ne se choisissent jamais.
  const aJour = enArbre ? arbre.data !== undefined : cherche === demande && data !== undefined;
  const trouvees = !enArbre && aJour && data ? (parcourir ? data.lignes : data.lignes.slice(0, PROPOSITIONS)).map(source.option) : [];
  const lignes: Ligne[] = enArbre
    ? aplatir(arbre.data ?? [], ouverts, entiers)
    : (parcourir && !entiers.has("")
        ? trouvees.slice(0, LIMITE)
        : trouvees
      ).map((option) => ({ genre: "element" as const, option, niveau: 0, enfants: 0, deplie: false, selectionnable: true }));
  if (!enArbre && parcourir && !entiers.has("") && trouvees.length > LIMITE) {
    lignes.push({ genre: "reste", cle: "", niveau: 0, nombre: trouvees.length - LIMITE });
  }
  const options = lignes.flatMap((l) => (l.genre === "element" ? [l.option] : []));
  const deplie = ouvert && lignes.length > 0;
  // Sans place en dessous (la liste mesure au plus 16rem), elle s'ouvre par-dessus le champ : jamais coupée.
  const champ = useRef<HTMLDivElement>(null);
  const [versLeHaut, definirVersLeHaut] = useState(false);
  function ouvrir() {
    const zone = champ.current;
    if (zone) {
      const boite = zone.getBoundingClientRect();
      const dessous = window.innerHeight - boite.bottom;
      definirVersLeHaut(dessous < 260 && boite.top > dessous);
    }
    definirOuvert(true);
  }
  const rang = Math.min(actif, Math.max(lignes.length - 1, 0));
  const ligneActive = lignes[rang];

  const fermer = () => {
    definirOuvert(false);
    attendue.current = null;
    definirActif(0);
  };
  const choisir = (o: Option) => {
    onChange({ texte: intitule(o), choix: o });
    fermer();
  };

  const basculer = (code: string) =>
    definirOuverts((avant) => {
      const apres = new Set(avant);
      if (!apres.delete(code)) apres.add(code);
      return apres;
    });
  const montrerReste = (cle: string) => definirEntiers((avant) => new Set(avant).add(cle));
  /** Un clic ou « Entrée » sur une ligne : choisir l'élément, le déplier si c'est un total, ou montrer le reste. */
  function activer(ligne: Ligne | undefined) {
    if (!ligne) return;
    if (ligne.genre === "reste") montrerReste(ligne.cle);
    else if (ligne.selectionnable) choisir(ligne.option);
    else if (ligne.enfants > 0) basculer(ligne.option.code);
  }

  /** La touche est arrivée avant les résultats : le choix se fait quand ils sont là. */
  async function choisirPlusTard(reprise: Reprise) {
    const attente = { texte: valeur.texte.trim(), reprise };
    attendue.current = attente;
    try {
      const page = await client.fetchQuery(requete(attente.texte));
      if (attendue.current !== attente) return;
      const trouve = trouver(page.lignes.map(source.option), attente.texte, reprise);
      attendue.current = null;
      if (trouve) choisir(trouve);
    } catch {
      attendue.current = null; // la liste ouverte dit déjà pourquoi la recherche a échoué
    }
  }

  /** Aux flèches, la proposition active reste visible dans une liste qui défile. */
  function montrer(i: number) {
    const element = document.getElementById(`${id}-${i}`);
    if (element && "scrollIntoView" in element) element.scrollIntoView({ block: "nearest" });
  }

  function auClavier(e: KeyboardEvent) {
    if (lectureSeule) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!ouvert) ouvrir();
      else if (lignes.length > 0) {
        const suivant = (rang + (e.key === "ArrowDown" ? 1 : lignes.length - 1)) % lignes.length;
        definirActif(suivant);
        montrer(suivant);
      }
    } else if (enArbre && ouvert && (e.key === "ArrowRight" || e.key === "ArrowLeft") && ligneActive?.genre === "element") {
      // Dans l'arbre, → déplie et ← replie ; sans texte à éditer, ces touches ne servent à rien d'autre.
      const { option, enfants, deplie: ouvertLigne } = ligneActive;
      if (enfants > 0 && ouvertLigne === (e.key === "ArrowLeft")) {
        e.preventDefault();
        basculer(option.code);
      }
    } else if (e.key === "Enter" && ouvert) {
      e.preventDefault(); // ce premier « Entrée » choisit ; il n'enregistre pas
      if (ligneActive) activer(ligneActive);
      else if (!aJour) void choisirPlusTard("premier");
    } else if (e.key === "Escape" && ouvert) {
      e.preventDefault();
      e.stopPropagation();
      fermer();
    }
  }

  function enQuittant() {
    definirOuvert(false);
    if (valeur.choix || !valeur.texte.trim() || attendue.current?.reprise === "premier") return;
    const exact = trouver(options, valeur.texte, "exact");
    if (exact) choisir(exact);
    else if (!aJour) void choisirPlusTard("exact");
  }

  const decrit = [aide ? `${id}-aide` : null, erreur ? `${id}-erreur` : null].filter(Boolean).join(" ");
  return (
    <div className="champ combo" ref={champ}>
      <label className="champ__etiquette" htmlFor={id}>
        {etiquette}
      </label>
      <input
        id={id}
        ref={ref}
        className="champ__saisie"
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={deplie}
        aria-controls={`${id}-liste`}
        aria-activedescendant={deplie ? `${id}-${rang}` : undefined}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={decrit || undefined}
        readOnly={lectureSeule}
        placeholder={placeholder}
        value={valeur.texte}
        onChange={(e) => {
          onChange({ texte: e.target.value, choix: null });
          if (e.target.value.trim() !== "" || parcourir) ouvrir();
          else definirOuvert(false);
          attendue.current = null;
          definirActif(0);
        }}
        onClick={() => {
          if (parcourir && !lectureSeule) ouvrir();
        }}
        onKeyDown={auClavier}
        onBlur={enQuittant}
      />
      <ul
        id={`${id}-liste`}
        role={enArbre ? "tree" : "listbox"}
        aria-label={etiquette}
        className={versLeHaut ? "combo__liste combo__liste--haut" : "combo__liste"}
        hidden={!deplie}
      >
        {lignes.map((ligne, i) =>
          ligne.genre === "reste" ? (
            <li
              key={`reste-${ligne.cle}`}
              id={`${id}-${i}`}
              role="none"
              className="combo__reste"
              style={{ paddingInlineStart: `calc(var(--s3) + ${ligne.niveau} * 1.25rem)` }}
            >
              <button
                type="button"
                tabIndex={-1}
                className="combo__reste-bouton"
                data-actif={i === rang ? "" : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => montrerReste(ligne.cle)}
              >
                {t("saisie.afficher_reste", { nombre: ligne.nombre })}
              </button>
            </li>
          ) : (
            <li
              key={ligne.option.code}
              id={`${id}-${i}`}
              role={enArbre ? "treeitem" : "option"}
              aria-selected={i === rang}
              aria-level={enArbre ? ligne.niveau + 1 : undefined}
              aria-expanded={enArbre && ligne.enfants > 0 ? ligne.deplie : undefined}
              className={ligne.selectionnable ? "combo__option" : "combo__option combo__option--total"}
              style={enArbre ? { paddingInlineStart: `calc(var(--s2) + ${ligne.niveau} * 1.25rem)` } : undefined}
              // La souris ne doit pas faire quitter le champ avant le choix.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => activer(ligne)}
            >
              {enArbre &&
                (ligne.enfants > 0 ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="combo__pli"
                    aria-label={t(ligne.deplie ? "saisie.replier" : "saisie.deplier", { element: ligne.option.code })}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      basculer(ligne.option.code);
                    }}
                  >
                    {ligne.deplie ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="combo__pli" aria-hidden="true" />
                ))}
              {intitule(ligne.option)}
            </li>
          ),
        )}
      </ul>
      {ouvert && aJour && lignes.length === 0 && (
        <p role="status" className="champ__aide">
          {t("saisie.aucun_resultat")}
        </p>
      )}
      {parcourir && !enArbre && deplie && data !== undefined && data.total > trouvees.length && (
        <p role="status" className="champ__aide">
          {t("saisie.preciser", { affiches: trouvees.length, total: data.total })}
        </p>
      )}
      {ouvert && error && (
        <p role="alert" className="champ__erreur">
          {messageErreur(error, t)}
        </p>
      )}
      {aide && (
        <p id={`${id}-aide`} className="champ__aide">
          {aide}
        </p>
      )}
      {erreur && (
        <p id={`${id}-erreur`} className="champ__erreur" role="alert">
          {erreur}
        </p>
      )}
    </div>
  );
}
