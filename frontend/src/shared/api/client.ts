/**
 * Le client de l'API de l’UGP. Toutes les requêtes passent ici : session par cookie, jeton CSRF
 * sur tout ce qui modifie, erreurs `{code, message, champ}` du serveur rendues en `ErreurApi`.
 *
 * Les montants arrivent en CHAÎNES et le restent : ce client ne convertit rien.
 */

const BASE = "/api";
const MODIFIE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export class ErreurApi extends Error {
  readonly statut: number;
  readonly code: string;

  /** Le champ de la saisie que vise un refus, quand le serveur le nomme. */
  readonly champ: string | undefined;

  /** Le corps JSON du refus, pour les refus qui portent plus que `{code, message}` (rapport d'import). */
  readonly corps: unknown;

  constructor(statut: number, code: string, message: string, champ?: string, corps?: unknown) {
    super(message);
    this.corps = corps;
    this.name = "ErreurApi";
    this.statut = statut;
    this.code = code;
    this.champ = champ;
  }
}

export interface OptionsAppel {
  methode?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  corps?: unknown;
  signal?: AbortSignal;
  /** Interne : la requête a déjà été rejouée une fois avec un jeton CSRF frais. */
  rejouee?: boolean;
  /** Un 401 attendu (« suis-je connecté ? ») ne doit pas déclencher « votre session a expiré ». */
  sansAlerteSession?: boolean;
}

let langue = "fr";
let sessionPerdue: (() => void) | null = null;
let modification: (() => void) | null = null;
let etapeRequise: (() => void) | null = null;

/** Le serveur refuse tout tant que l'une de ces étapes du compte n'est pas faite. */
const ETAPES = new Set(["MOT_DE_PASSE_A_CHANGER", "DOUBLE_FACTEUR_REQUIS"]);

/** La langue demandée au serveur (messages d'erreur, libellés). */
export function definirLangueApi(code: string): void {
  langue = code;
}

/** L'application s'abonne ici pour ramener l'utilisateur à la connexion quand sa session tombe. */
export function surNonAuthentifie(rappel: (() => void) | null): void {
  sessionPerdue = rappel;
}

/** L'application s'abonne ici : une étape du compte est devenue obligatoire en cours d'usage. */
export function surEtapeRequise(rappel: (() => void) | null): void {
  etapeRequise = rappel;
}

/** L'application périme son cache après chaque écriture réussie (voir app/fraicheur). */
export function surModification(rappel: (() => void) | null): void {
  modification = rappel;
}

let joignable = true;
const abonnesReseau = new Set<() => void>();

/** Le dernier appel a-t-il atteint le serveur ? Plus sûr que `navigator.onLine`. */
export const estJoignable = (): boolean => joignable;

export function surReseau(rappel: () => void): () => void {
  abonnesReseau.add(rappel);
  return () => abonnesReseau.delete(rappel);
}

export function constater(reponseRecue: boolean): void {
  if (joignable === reponseRecue) return;
  joignable = reponseRecue;
  abonnesReseau.forEach((rappel) => rappel());
}

/** Le serveur répond-il de nouveau ? Ne lit que `/api/sante`, sans donnée ni droit. */
export async function verifierReseau(): Promise<void> {
  try {
    constater((await fetch(`${BASE}/sante`, { credentials: "omit" })).ok);
  } catch {
    constater(false);
  }
}

function jetonDuCookie(): string | null {
  const trouve = document.cookie.split("; ").find((c) => c.startsWith("csrftoken="));
  const valeur = trouve?.slice("csrftoken=".length);
  return valeur ? decodeURIComponent(valeur) : null;
}

async function assurerJeton(): Promise<string> {
  const existant = jetonDuCookie();
  if (existant) return existant;
  await appeler("/connexion"); // le serveur pose le cookie dans la réponse
  const apres = jetonDuCookie();
  if (!apres) throw new ErreurApi(0, "ERREUR_RESEAU", "Jeton CSRF indisponible");
  return apres;
}

async function lireCorps(reponse: Response): Promise<unknown> {
  const texte = await reponse.text();
  if (!texte) return undefined;
  try {
    return JSON.parse(texte) as unknown;
  } catch {
    return undefined; // ni du JSON, ni lisible : on ne montre jamais une page d'erreur brute
  }
}

export async function appeler<T = unknown>(chemin: string, options: OptionsAppel = {}): Promise<T> {
  const methode = options.methode ?? "GET";
  const entetes = new Headers({ Accept: "application/json", "Accept-Language": langue });
  if (MODIFIE.has(methode)) entetes.set("X-CSRFToken", await assurerJeton());
  const init: RequestInit = { method: methode, headers: entetes, credentials: "same-origin" };
  if (options.corps instanceof FormData) {
    // Multipart : le navigateur pose lui-même le Content-Type et sa frontière.
    init.body = options.corps;
  } else if (options.corps !== undefined) {
    entetes.set("Content-Type", "application/json");
    init.body = JSON.stringify(options.corps);
  }
  if (options.signal) init.signal = options.signal;

  let reponse: Response;
  try {
    reponse = await fetch(`${BASE}${chemin}`, init);
  } catch {
    if (!options.signal?.aborted) constater(false);
    throw new ErreurApi(0, "ERREUR_RESEAU", "Le serveur est injoignable.");
  }

  const corps = await lireCorps(reponse);
  // nginx répond à la place de l'API quand elle est arrêtée : une page 502, 503 ou 504, jamais un `{code}`.
  const relaisSeul = corps === undefined && [502, 503, 504].includes(reponse.status);
  constater(!relaisSeul);
  if (relaisSeul) throw new ErreurApi(0, "ERREUR_RESEAU", "Le serveur est injoignable.");
  if (reponse.ok) {
    if (MODIFIE.has(methode)) modification?.();
    return corps as T;
  }

  const donnees = (corps ?? {}) as { code?: unknown; message?: unknown; champ?: unknown };
  // Un 403 sans `{code}` est la page de Django pour un jeton CSRF refusé : l'API, elle, donne toujours un code.
  const sansCode = reponse.status === 403 ? "CSRF_INVALIDE" : "ERREUR_SERVEUR";
  const code = typeof donnees.code === "string" ? donnees.code : sansCode;
  const message =
    typeof donnees.message === "string" ? donnees.message : `Erreur du serveur (${reponse.status}).`;
  if (reponse.status === 403 && code === "CSRF_INVALIDE" && MODIFIE.has(methode) && !options.rejouee) {
    // Jeton périmé (cookie effacé, connexion faite dans un autre onglet) : on en demande un frais,
    // une seule fois, puis on rejoue. Si cela échoue encore, l'erreur est montrée telle quelle.
    await appeler("/connexion");
    return appeler<T>(chemin, { ...options, rejouee: true });
  }
  if (reponse.status === 401 && code === "NON_CONNECTE" && !options.sansAlerteSession) sessionPerdue?.();
  if (reponse.status === 403 && ETAPES.has(code)) etapeRequise?.();
  throw new ErreurApi(reponse.status, code, message, typeof donnees.champ === "string" ? donnees.champ : undefined, corps);
}

/** Un fichier servi par l'API : son contenu binaire et le nom proposé à l'enregistrement. */
export interface FichierApi {
  nom: string;
  contenu: Blob;
}

/** Un téléchargement binaire : la brique d'édition sert Excel et PDF par ici. */
export async function appelerFichier(chemin: string): Promise<FichierApi> {
  const entetes = new Headers({ "Accept-Language": langue });
  let reponse: Response;
  try {
    reponse = await fetch(`${BASE}${chemin}`, { headers: entetes, credentials: "same-origin" });
  } catch {
    throw new ErreurApi(0, "ERREUR_RESEAU", "Le serveur est injoignable.");
  }
  if (!reponse.ok) {
    const donnees = (await lireCorps(reponse)) as { code?: unknown; message?: unknown } | undefined;
    const code = typeof donnees?.code === "string" ? donnees.code : "ERREUR_SERVEUR";
    const message =
      typeof donnees?.message === "string" ? donnees.message : `Erreur du serveur (${reponse.status}).`;
    throw new ErreurApi(reponse.status, code, message);
  }
  const disposition = reponse.headers.get("Content-Disposition") ?? "";
  const nom = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "edition";
  return { nom, contenu: await reponse.blob() };
}
