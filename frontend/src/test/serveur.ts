/**
 * Un faux serveur fidèle à `backend/ugp/vues/noyau.py` : mêmes statuts, mêmes codes, même exigence de
 * jeton CSRF, mêmes étapes du compte. Il permet de tester des parcours entiers sans réseau.
 */
import type { Moi } from "../shared/session/types";

export interface Compte {
  courriel: string;
  motDePasse: string;
  /** Le code attendu à la connexion ; absent : pas de double facteur. */
  code?: string;
  moi: Moi;
}

type Reponse = { statut?: number; corps: unknown };

export interface FauxServeur {
  appels: { methode: string; url: string; corps: unknown }[];
  /** La session tombe (30 minutes sans rien faire). */
  expirer(): void;
  panneReseau: boolean;
  panneServeur: boolean;
  connecte(): Compte | null;
  /** Quand défini, le serveur attend cette promesse avant de répondre. */
  retard: Promise<void> | null;
  /** Par chemin sans paramètres : les lectures, puis les écritures. */
  listes: Record<string, (recherche: URLSearchParams) => Reponse>;
  creations: Record<string, (corps: Record<string, unknown>) => Reponse>;
  modifications: Record<string, (corps: Record<string, unknown>) => Reponse>;
  suppressions: Record<string, () => Reponse>;
  /** Ouvre directement une session (comme si la personne s'était déjà connectée). */
  ouvrirSession(courriel: string): void;
}

export const CODE_ATTENDU = "123456";
export const ADRESSE_OTP = "otpauth://totp/Suivi%20des%20dons:x?secret=JBSWY3DPEHPK3PXP&issuer=Suivi%20des%20dons";
export const CODES_SECOURS = Array.from({ length: 10 }, (_, i) => `secours${i}`);
const TENTATIVES_MAX = 8;

export function demarrerServeur(comptes: Compte[]): FauxServeur {
  let connecte: Compte | null = null;
  let tentatives = 0;
  const serveur: FauxServeur = {
    appels: [],
    expirer: () => {
      connecte = null;
    },
    panneReseau: false,
    panneServeur: false,
    retard: null,
    listes: {},
    creations: {},
    modifications: {},
    suppressions: {},
    connecte: () => connecte,
    ouvrirSession: (courriel) => {
      connecte = comptes.find((c) => c.courriel === courriel) ?? null;
    },
  };
  const json = (corps: unknown, statut = 200) =>
    new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json" } });
  const vide = () => new Response(null, { status: 204 });
  const refus = (statut: number, code: string, champ: string | null = null) => json({ code, message: `Message ${code}`, champ }, statut);

  function connexion(corps: Record<string, unknown>): Response {
    if (++tentatives > TENTATIVES_MAX) return refus(429, "TROP_DE_TENTATIVES");
    const trouve = comptes.find((c) => c.courriel === corps.courriel && c.motDePasse === corps.mot_de_passe);
    if (!trouve) return refus(401, "IDENTIFIANTS_INVALIDES");
    if (trouve.code && !corps.code) return refus(401, "CODE_REQUIS");
    if (trouve.code && corps.code !== trouve.code) return refus(401, "IDENTIFIANTS_INVALIDES");
    connecte = trouve;
    return vide();
  }

  function compte(c: Compte, chemin: string, corps: Record<string, unknown>): Response | null {
    if (chemin === "/deconnexion") {
      connecte = null;
      return vide();
    }
    if (chemin === "/moi/mot-de-passe") {
      if (corps.actuel !== c.motDePasse) return refus(422, "SAISIE_INVALIDE", "actuel");
      if (corps.nouveau === "motdepasse-courant") return refus(422, "SAISIE_INVALIDE", "nouveau");
      c.motDePasse = String(corps.nouveau);
      if (c.moi.etape === "MOT_DE_PASSE_A_CHANGER") {
        c.moi = { ...c.moi, etape: c.moi.role === "lecteur" || c.moi.role === "point_focal" ? null : "DOUBLE_FACTEUR_REQUIS" };
      }
      return vide();
    }
    if (chemin === "/moi/double-facteur") {
      if (c.code) return refus(409, "DEJA_EXISTANT");
      if (!corps.code) return json({ adresse: ADRESSE_OTP });
      if (corps.code !== CODE_ATTENDU) return refus(422, "SAISIE_INVALIDE", "code");
      c.code = CODE_ATTENDU;
      c.moi = { ...c.moi, etape: null };
      return vide();
    }
    if (chemin === "/moi/codes-secours") return c.moi.etape ? refus(403, c.moi.etape) : json({ codes: CODES_SECOURS }, 201);
    return null;
  }

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const methode = (init.method ?? "GET").toUpperCase();
      const corps =
        init.body instanceof FormData
          ? Object.fromEntries(init.body.entries())
          : init.body
            ? (JSON.parse(init.body as string) as Record<string, unknown>)
            : {};
      serveur.appels.push({ methode, url, corps: init.body ? corps : undefined });
      if (serveur.panneReseau) throw new TypeError("Failed to fetch");
      if (serveur.panneServeur) return new Response("<html>boom</html>", { status: 500 });
      const [chemin = "", requete = ""] = url.replace("/api", "").split("?");
      if (chemin === "/sante") return json({ etat: "ok" });
      if (chemin === "/connexion" && methode === "GET") {
        document.cookie = "csrftoken=jeton-de-test; path=/";
        return vide();
      }
      if (methode !== "GET" && new Headers(init.headers).get("X-CSRFToken") !== "jeton-de-test") {
        return new Response("<h1>Forbidden</h1>", { status: 403 }); // la page de Django
      }
      if (chemin === "/connexion") return connexion(corps);
      if (!connecte) return refus(401, "NON_CONNECTE");
      if (serveur.retard) await serveur.retard;
      if (chemin === "/moi" && methode === "GET") return json(connecte.moi);
      const reponse =
        methode === "GET"
          ? serveur.listes[chemin]?.(new URLSearchParams(requete))
          : methode === "POST"
            ? serveur.creations[chemin]?.(corps)
            : methode === "DELETE"
              ? serveur.suppressions[chemin]?.()
              : serveur.modifications[chemin]?.(corps);
      if (reponse) return reponse.statut === 204 ? vide() : json(reponse.corps, reponse.statut ?? 200);
      return (methode === "POST" ? compte(connecte, chemin, corps) : null) ?? refus(404, "INTROUVABLE");
    }),
  );
  return serveur;
}

/** Un compte fictif : `amina` devient `amina@exemple.test`. */
export function unCompte(nom: string, options: Partial<Moi> & { code?: string } = {}): Compte {
  const { code, ...moi } = options;
  return {
    courriel: `${nom}@exemple.test`,
    motDePasse: "motdepasse-solide",
    ...(code ? { code } : {}),
    moi: {
      id: `u-${nom}`,
      nom: `${nom[0]?.toUpperCase()}${nom.slice(1)} Test`,
      fonction: "",
      role: "point_focal",
      organisation: "Administration d'essai",
      langue: "fr",
      centrale: false,
      entite_id: moi.centrale ? "e-centrale" : "e-ministere",
      etape: null,
      ...moi,
    },
  };
}
