import { ErreurApi, appeler, constater, definirLangueApi, estJoignable, surEtapeRequise, surNonAuthentifie, verifierReseau } from "./client";

type Appel = { url: string; init: RequestInit };
let appels: Appel[];

function simuler(...reponses: (Response | Error)[]) {
  appels = [];
  const file = [...reponses];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      appels.push({ url, init });
      const suivante = file.shift();
      if (!suivante) throw new Error("appel non prévu");
      if (suivante instanceof Error) throw suivante;
      return suivante;
    }),
  );
}

const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  definirLangueApi("fr");
  surNonAuthentifie(null);
});
afterEach(() => vi.unstubAllGlobals());

describe("requêtes", () => {
  it("lit en GET sous /api, avec la session et la langue, sans jeton CSRF", async () => {
    simuler(json({ bonjour: "monde" }));
    expect(await appeler("/moi")).toEqual({ bonjour: "monde" });
    const { url, init } = appels[0] as Appel;
    expect(url).toBe("/api/moi");
    expect(init.credentials).toBe("same-origin");
    const entetes = new Headers(init.headers);
    expect(entetes.get("Accept-Language")).toBe("fr");
    expect(entetes.get("X-CSRFToken")).toBeNull();
  });

  it("demande les messages dans la langue choisie par l'utilisateur", async () => {
    definirLangueApi("en");
    simuler(json({}));
    await appeler("/moi");
    expect(new Headers((appels[0] as Appel).init.headers).get("Accept-Language")).toBe("en");
  });

  it("joint le jeton CSRF du cookie à toute requête qui modifie", async () => {
    document.cookie = "csrftoken=jeton-abc; path=/";
    simuler(json({ ok: true }));
    await appeler("/envoi", { methode: "POST", corps: { identifiant: "a" } });
    const { init } = appels[0] as Appel;
    expect(new Headers(init.headers).get("X-CSRFToken")).toBe("jeton-abc");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(init.body).toBe('{"identifiant":"a"}');
  });

  it("demande d'abord le jeton quand le cookie manque, puis rejoue la requête avec lui", async () => {
    appels = [];
    const reponses = [json({ csrf: "frais" }), json({ ok: true })];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        appels.push({ url, init });
        if (url.endsWith("/connexion")) document.cookie = "csrftoken=frais; path=/"; // le navigateur
        return reponses.shift() as Response;
      }),
    );
    await appeler("/deconnexion", { methode: "POST" });
    expect(appels.map((a) => a.url)).toEqual(["/api/connexion", "/api/deconnexion"]);
    expect(new Headers((appels[1] as Appel).init.headers).get("X-CSRFToken")).toBe("frais");
  });

  it("rend undefined pour une réponse sans contenu", async () => {
    simuler(new Response(null, { status: 204 }));
    document.cookie = "csrftoken=x; path=/";
    expect(await appeler("/deconnexion", { methode: "POST" })).toBeUndefined();
  });
});

describe("jeton CSRF périmé", () => {
  // Django répond par une page HTML, pas par `{code}`.
  const refus = () => new Response("<h1>Forbidden</h1>", { status: 403 });

  it("redemande un jeton frais puis rejoue la requête, une seule fois", async () => {
    document.cookie = "csrftoken=perime; path=/";
    appels = [];
    const reponses = [refus(), json({ csrf: "frais" }), json({ ok: true })];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        appels.push({ url, init });
        if (url.endsWith("/connexion")) document.cookie = "csrftoken=frais; path=/";
        return reponses.shift() as Response;
      }),
    );
    expect(await appeler("/envoi", { methode: "POST", corps: {} })).toEqual({ ok: true });
    expect(appels.map((a) => a.url)).toEqual([
      "/api/envoi",
      "/api/connexion",
      "/api/envoi",
    ]);
    expect(new Headers((appels[2] as Appel).init.headers).get("X-CSRFToken")).toBe("frais");
  });

  it("n'insiste pas : si le deuxième essai échoue aussi, l'erreur est rendue (pas de boucle)", async () => {
    document.cookie = "csrftoken=perime; path=/";
    simuler(refus(), json({ csrf: "x" }), refus());
    const erreur = (await appeler("/x/", { methode: "POST" }).catch((e) => e)) as ErreurApi;
    expect(erreur).toMatchObject({ statut: 403, code: "CSRF_INVALIDE" });
    expect(appels).toHaveLength(3);
  });

  it("ne rejoue jamais une lecture", async () => {
    simuler(refus());
    await appeler("/x/").catch(() => undefined);
    expect(appels).toHaveLength(1);
  });
});

describe("erreurs", () => {
  it("transforme {code, message} du serveur en ErreurApi", async () => {
    simuler(json({ code: "REGLE_INVALIDE", message: "Montant invalide" }, 422));
    const erreur = await appeler("/x/").catch((e) => e);
    expect(erreur).toBeInstanceOf(ErreurApi);
    expect(erreur).toMatchObject({ statut: 422, code: "REGLE_INVALIDE", message: "Montant invalide" });
  });

  it("n'expose jamais une page d'erreur HTML : un code stable, pas le contenu", async () => {
    simuler(new Response("<html>Traceback secret</html>", { status: 500 }));
    const erreur = (await appeler("/x/").catch((e) => e)) as ErreurApi;
    expect(erreur).toMatchObject({ statut: 500, code: "ERREUR_SERVEUR" });
    expect(erreur.message).not.toContain("Traceback");
  });

  it("distingue une coupure réseau d'une erreur du serveur", async () => {
    simuler(new TypeError("Failed to fetch"));
    expect(await appeler("/x/").catch((e) => e)).toMatchObject({ statut: 0, code: "ERREUR_RESEAU" });
  });

  it("signale une session perdue (401 NON_CONNECTE) à l'application, une seule fois", async () => {
    const perdue = vi.fn();
    surNonAuthentifie(perdue);
    simuler(json({ code: "NON_CONNECTE", message: "Connexion requise" }, 401));
    await appeler("/moi").catch(() => undefined);
    expect(perdue).toHaveBeenCalledTimes(1);
  });

  it("ne déclenche pas « session expirée » pour une lecture dont le 401 est attendu", async () => {
    const perdue = vi.fn();
    surNonAuthentifie(perdue);
    simuler(json({ code: "NON_CONNECTE", message: "Connexion requise" }, 401));
    await appeler("/moi", { sansAlerteSession: true }).catch(() => undefined);
    expect(perdue).not.toHaveBeenCalled();
  });

  it("ne confond pas un mauvais mot de passe avec une session perdue", async () => {
    const perdue = vi.fn();
    surNonAuthentifie(perdue);
    document.cookie = "csrftoken=x; path=/";
    simuler(json({ code: "IDENTIFIANTS_INVALIDES", message: "Incorrect" }, 401));
    await appeler("/envoi", { methode: "POST", corps: {} }).catch(() => undefined);
    expect(perdue).not.toHaveBeenCalled();
  });

  it("signale une étape du compte devenue obligatoire, pas un simple refus de droit", async () => {
    const etape = vi.fn();
    surEtapeRequise(etape);
    simuler(json({ code: "ACCES_REFUSE", message: "Refusé" }, 403), json({ code: "DOUBLE_FACTEUR_REQUIS", message: "Code" }, 403));
    await appeler("/dons").catch(() => undefined);
    expect(etape).not.toHaveBeenCalled();
    await appeler("/dons").catch(() => undefined);
    expect(etape).toHaveBeenCalledTimes(1);
    surEtapeRequise(null);
  });
});

describe("réseau", () => {
  it("retient qu'un appel n'a pas atteint le serveur, puis que le serveur répond de nouveau", async () => {
    constater(true);
    simuler(new TypeError("Failed to fetch"), new TypeError("Failed to fetch"), json({ etat: "ok" }));
    await appeler("/dons").catch(() => undefined);
    expect(estJoignable()).toBe(false);
    await verifierReseau();
    expect(estJoignable()).toBe(false);
    await verifierReseau();
    expect(estJoignable()).toBe(true);
    expect((appels[2] as Appel).url).toBe("/api/sante");
  });
});

describe("serveur arrêté derrière nginx", () => {
  afterEach(() => constater(true));

  it.each([502, 503, 504])("une page %i du relais vaut « injoignable », jusqu'au retour de l'API", async (statut) => {
    simuler(new Response("<html>nginx</html>", { status: statut }), new Response("", { status: 502 }), json({ etat: "ok" }));
    await expect(appeler("/dons")).rejects.toMatchObject({ statut: 0, code: "ERREUR_RESEAU" });
    expect(estJoignable()).toBe(false);
    await verifierReseau();
    expect(estJoignable()).toBe(false);
    await verifierReseau();
    expect(estJoignable()).toBe(true);
  });

  it("un refus 503 de l'API elle-même reste son message", async () => {
    simuler(json({ code: "REESSAYER", message: "Occupé", champ: null }, 503));
    await expect(appeler("/dons")).rejects.toMatchObject({ statut: 503, code: "REESSAYER" });
    expect(estJoignable()).toBe(true);
  });
});
