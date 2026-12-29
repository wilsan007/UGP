import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { appeler } from "../shared/api/client";
import { violations } from "../test/accessibilite";
import { monter, nettoyer } from "../test/monter";
import { ADRESSE_OTP, CODE_ATTENDU, CODES_SECOURS, unCompte } from "../test/serveur";

afterEach(nettoyer);

type Monte = Awaited<ReturnType<typeof monter>>;
const chemin = (m: Monte) => m.routeur.state.location.pathname;
const titre = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });

/** Tout au clavier : le curseur est déjà dans le premier champ. */
async function seConnecter(nom = "amina", motDePasse = "motdepasse-solide") {
  await titre("Connexion");
  await waitFor(() => expect(screen.getByLabelText("Adresse de courriel")).toHaveFocus());
  await userEvent.keyboard(`${nom}@exemple.test`);
  await userEvent.tab();
  expect(screen.getByLabelText("Mot de passe")).toHaveFocus();
  await userEvent.keyboard(`${motDePasse}{Enter}`);
}

describe("accès protégé", () => {
  it("sans session, toute page renvoie à la connexion, puis à la page demandée avec ses paramètres", async () => {
    const m = await monter("/projets?q=eau");
    await titre("Connexion");
    expect(m.routeur.state.location.search).toMatchObject({ retour: "/projets?q=eau" });
    expect(screen.queryByText(/session a expiré/)).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    await seConnecter();
    await titre("Projets");
    expect(m.routeur.state.location.href).toBe("/projets?q=eau");
  });

  it.each(["//pirate.example/vol", "https://pirate.example", "/\\pirate.example"])(
    "n'accepte jamais un retour vers un autre site : %s",
    async (piege) => {
      const m = await monter(`/connexion?retour=${encodeURIComponent(piege)}`);
      await seConnecter();
      await titre("Tableau de bord");
      expect(chemin(m)).toBe("/tableau-de-bord");
    },
  );

  it("déjà connecté, la page de connexion mène à l'accueil", async () => {
    const m = await monter("/connexion", { connecteComme: "amina" });
    await titre("Tableau de bord");
    expect(chemin(m)).toBe("/tableau-de-bord");
  });

  it("une adresse inconnue donne une page introuvable, avec un retour", async () => {
    await monter("/nulle-part", { connecteComme: "amina" });
    await titre("Page introuvable");
    expect(screen.getByRole("link", { name: "Retour à l'accueil" })).toBeInTheDocument();
  });

  it("serveur injoignable à l'ouverture : on le dit, et « Réessayer » suffit", async () => {
    const m = await monter("/dons", { connecteComme: "amina", panneReseau: true });
    await titre("Une erreur est survenue");
    m.serveur.panneReseau = false;
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    await titre("Dons");
  });
});

describe("connexion", () => {
  it("valide les champs avant tout envoi et place le curseur sur le premier à corriger", async () => {
    const m = await monter("/connexion");
    await titre("Connexion");
    await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(screen.getByLabelText("Adresse de courriel")).toHaveAccessibleDescription("Saisissez votre adresse de courriel.");
    expect(screen.getByLabelText("Mot de passe")).toHaveAccessibleDescription("Saisissez votre mot de passe.");
    expect(screen.getByLabelText("Adresse de courriel")).toHaveFocus();
    expect(m.serveur.appels.some((a) => a.methode === "POST")).toBe(false);
  });

  it("un mauvais mot de passe est annoncé, vidé de l'écran, et rien n'en reste dans le navigateur", async () => {
    await monter("/connexion");
    await seConnecter("amina", "faux-mot-de-passe");
    expect(await screen.findByRole("alert")).toHaveTextContent("Message IDENTIFIANTS_INVALIDES");
    expect(screen.getByLabelText("Mot de passe")).toHaveValue("");
    expect(screen.getByLabelText("Mot de passe")).toHaveFocus();
    const garde = JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie;
    expect(garde).not.toContain("faux-mot-de-passe");
  });

  it("dit qu'il y a eu trop de tentatives", async () => {
    await monter("/connexion");
    await seConnecter("amina", "faux-0");
    for (let i = 1; i <= 8; i++) {
      await waitFor(() => expect(screen.getByLabelText("Mot de passe")).toHaveValue(""));
      await userEvent.type(screen.getByLabelText("Mot de passe"), `faux-${i}{Enter}`);
    }
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Message TROP_DE_TENTATIVES"));
  });

  it("ne montre jamais le contenu d'une page d'erreur du serveur", async () => {
    const m = await monter("/connexion");
    await titre("Connexion");
    m.serveur.panneServeur = true;
    await seConnecter();
    expect(await screen.findByRole("alert")).toHaveTextContent("Quelque chose s'est mal passé");
    expect(document.body).not.toHaveTextContent("boom");
  });

  it("laisse travailler le gestionnaire de mots de passe, et permet de relire sa saisie", async () => {
    await monter("/connexion");
    await titre("Connexion");
    const champ = screen.getByLabelText("Mot de passe");
    expect(screen.getByLabelText("Adresse de courriel")).toHaveAttribute("autocomplete", "username");
    expect(champ).toHaveAttribute("autocomplete", "current-password");
    expect(champ).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Afficher : Mot de passe" }));
    expect(champ).toHaveAttribute("type", "text");
  });

  it("ne demande le code qu'à qui en a un, y place le curseur, et accepte un code tapé avec des espaces", async () => {
    const m = await monter("/dons", { comptes: [unCompte("amina", { code: CODE_ATTENDU })] });
    await seConnecter();
    await titre("Code à usage unique");
    expect(screen.getByLabelText("Code")).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.keyboard("000000{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Code refusé");
    await waitFor(() => expect(screen.getByLabelText("Code")).toHaveValue(""));
    expect(screen.getByLabelText("Code")).toHaveFocus();
    await userEvent.keyboard("123 456{Enter}");
    await titre("Dons");
    expect(chemin(m)).toBe("/dons");
  });

  it("depuis le code, on peut changer de compte ; le mot de passe est oublié", async () => {
    await monter("/connexion", { comptes: [unCompte("amina", { code: CODE_ATTENDU })] });
    await seConnecter();
    await titre("Code à usage unique");
    await userEvent.click(screen.getByRole("button", { name: "Utiliser un autre compte" }));
    await titre("Connexion");
    expect(screen.getByLabelText("Mot de passe")).toHaveValue("");
    expect(screen.getByLabelText("Adresse de courriel")).toHaveFocus();
  });
});

describe("première connexion", () => {
  const nouveau = () => unCompte("amina", { role: "gestionnaire", centrale: true, etape: "MOT_DE_PASSE_A_CHANGER" });

  it("mot de passe, code, codes de secours, puis la page demandée : tout au clavier", async () => {
    const m = await monter("/dons", { comptes: [nouveau()] });
    await seConnecter();
    await titre("Choisissez votre mot de passe");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument(); // aucun écran tant que le serveur les refuse
    expect(await violations(m.rendu.container)).toEqual([]);
    screen.getByLabelText("Mot de passe actuel").focus();
    await userEvent.keyboard("motdepasse-solide");
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByLabelText("Nouveau mot de passe")).toHaveFocus();
    await userEvent.keyboard("quatre mots bien choisis");
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard("quatre mots bien choisis{Enter}");

    await titre("Activez le code à usage unique");
    expect(await screen.findByRole("img", { name: /QR code/ })).toBeInTheDocument();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ouvrir l'application/ })).toHaveAttribute("href", ADRESSE_OTP);
    expect(await violations(m.rendu.container)).toEqual([]);
    screen.getByLabelText(/Code à 6 chiffres/).focus();
    await userEvent.keyboard("999999{Enter}");
    await waitFor(() => expect(screen.getByLabelText(/Code à 6 chiffres/)).toHaveAccessibleDescription(/Code refusé/));
    expect(screen.getByLabelText(/Code à 6 chiffres/)).toHaveFocus();
    await userEvent.keyboard(`${CODE_ATTENDU}{Enter}`);

    await titre("Codes de secours");
    const liste = await screen.findByRole("list", { name: "Codes de secours" });
    expect(within(liste).getAllByRole("listitem").map((l) => l.textContent)).toEqual(CODES_SECOURS);
    expect(liste).toHaveFocus();
    expect(await violations(m.rendu.container)).toEqual([]);
    screen.getByRole("button", { name: /J'ai noté mes codes/ }).focus();
    await userEvent.keyboard("{Enter}");
    await titre("Dons");
    expect(chemin(m)).toBe("/dons");
    // Le secret n'a servi qu'une fois, et seule notre API a été appelée.
    const secrets = m.serveur.appels.filter((a) => a.url.endsWith("/double-facteur") && !(a.corps as { code?: string }).code);
    expect(secrets).toHaveLength(1);
    expect(m.serveur.appels.every((a) => a.url.startsWith("/api/"))).toBe(true);
    expect(m.queryClient.getQueryData(["double-facteur"])).toBeUndefined();
  });

  it("un rôle sans code va droit à la page demandée après son mot de passe", async () => {
    await monter("/projets", { comptes: [unCompte("amina", { etape: "MOT_DE_PASSE_A_CHANGER" })] });
    await seConnecter();
    await titre("Choisissez votre mot de passe");
    await userEvent.type(screen.getByLabelText("Mot de passe actuel"), "motdepasse-solide");
    await userEvent.type(screen.getByLabelText("Nouveau mot de passe"), "quatre mots bien choisis");
    await userEvent.type(screen.getByLabelText(/^Nouveau mot de passe, une seconde fois/), "quatre mots bien choisis{Enter}");
    await titre("Projets");
  });

  it("aucune page ne s'ouvre avant l'étape, et l'étape ne s'ouvre plus une fois faite", async () => {
    const m = await monter("/dons", { comptes: [nouveau()], connecteComme: "amina" });
    await titre("Choisissez votre mot de passe");
    await m.routeur.navigate({ to: "/projets" });
    await titre("Choisissez votre mot de passe");
    nettoyer();
    m.rendu.unmount();
    const fini = await monter("/premiers-pas/mot-de-passe", { connecteComme: "amina" });
    await titre("Tableau de bord");
    expect(chemin(fini)).toBe("/tableau-de-bord");
  });

  it("explique chaque refus sous le champ en cause", async () => {
    await monter("/dons", { comptes: [nouveau()], connecteComme: "amina" });
    await titre("Choisissez votre mot de passe");
    const champ = (nom: string | RegExp) => screen.getByLabelText(nom);
    const saisir = async (actuel: string, neuf: string, encore = neuf) => {
      for (const [nom, valeur] of [["Mot de passe actuel", actuel], ["Nouveau mot de passe", neuf], [/^Nouveau mot de passe, une seconde fois/, encore]] as const) {
        await userEvent.clear(champ(nom));
        if (valeur) await userEvent.type(champ(nom), valeur);
      }
      await userEvent.click(screen.getByRole("button", { name: "Changer le mot de passe" }));
    };
    await saisir("", "court");
    expect(champ("Mot de passe actuel")).toHaveFocus();
    expect(champ("Nouveau mot de passe")).toHaveAccessibleDescription(/au moins 12/);
    await saisir("motdepasse-solide", "motdepasse-solide");
    expect(champ("Nouveau mot de passe")).toHaveAccessibleDescription(/différent de l'actuel/);
    await saisir("motdepasse-solide", "quatre mots bien choisis", "autre chose");
    expect(champ(/^Nouveau mot de passe, une seconde fois/)).toHaveAccessibleDescription(/diffèrent/);
    await saisir("pas-le-bon-mot", "quatre mots bien choisis");
    await waitFor(() => expect(champ("Mot de passe actuel")).toHaveAccessibleDescription("Ce n'est pas votre mot de passe actuel."));
    await saisir("motdepasse-solide", "motdepasse-courant");
    await waitFor(() => expect(champ("Nouveau mot de passe")).toHaveAccessibleDescription(/trop courant/));
  });

  it("code déjà activé par ailleurs : on dit de se reconnecter", async () => {
    const compte = unCompte("amina", { role: "decideur", etape: "DOUBLE_FACTEUR_REQUIS", code: CODE_ATTENDU });
    await monter("/", { comptes: [compte], connecteComme: "amina" });
    expect(await screen.findByText(/déjà actif sur ce compte/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Se déconnecter" })).toBeInTheDocument();
  });
});

describe("déconnexion et session perdue", () => {
  it("se déconnecter ferme la session et oublie tout ce qui a été lu", async () => {
    const m = await monter("/dons", { connecteComme: "amina" });
    await titre("Dons");
    m.queryClient.setQueryData(["dons"], ["confidentiel"]);
    await userEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    await titre("Connexion");
    expect(m.serveur.connecte()).toBeNull();
    expect(m.queryClient.getQueryData(["dons"])).toBeUndefined();
    await m.routeur.navigate({ to: "/dons" });
    await titre("Connexion");
  });

  it("si la déconnexion échoue, on ne fait pas semblant d'être déconnecté", async () => {
    const m = await monter("/dons", { connecteComme: "amina" });
    await titre("Dons");
    m.serveur.panneReseau = true;
    await userEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("injoignable");
    await titre("Dons");
  });

  it("une session qui expire ramène à la connexion avec un avis, puis à la même page", async () => {
    const m = await monter("/projets?q=eau", { connecteComme: "amina" });
    await titre("Projets");
    m.queryClient.setQueryData(["projets"], ["confidentiel"]);
    m.serveur.expirer();
    await appeler("/projets").catch(() => undefined);
    await titre("Connexion");
    expect(screen.getByText(/Votre session a expiré/)).toBeInTheDocument();
    expect(m.queryClient.getQueryData(["projets"])).toBeUndefined();
    await seConnecter();
    await titre("Projets");
    expect(m.routeur.state.location.href).toBe("/projets?q=eau");
  });

  it("un code devenu obligatoire en cours d'usage mène à son activation", async () => {
    const m = await monter("/dons", { connecteComme: "amina" });
    await titre("Dons");
    const compte = m.serveur.connecte()!;
    compte.moi = { ...compte.moi, role: "gestionnaire", etape: "DOUBLE_FACTEUR_REQUIS" };
    await appeler("/moi/codes-secours", { methode: "POST", corps: {} }).catch(() => undefined);
    await titre("Activez le code à usage unique");
  });
});

describe("navigation", () => {
  const tuiles = () => within(screen.getByRole("navigation", { name: "Navigation principale" })).getAllByRole("link").map((l) => l.textContent);
  const COMMUNES = ["Tableau de bord", "Financements", "Projets", "PTBA", "Décaissements"];

  it.each([
    ["administrateur", true, [...COMMUNES, "Besoins de financement", "Administration"]],
    ["gestionnaire", true, [...COMMUNES, "Besoins de financement"]],
    ["decideur", true, [...COMMUNES, "Besoins de financement", "Administration"]],
    ["lecteur", true, COMMUNES],
    ["responsable_entite", false, COMMUNES],
    ["point_focal", false, COMMUNES],
  ] as const)("la barre montre les écrans du rôle : %s", async (role, centrale, attendues) => {
    await monter("/", { comptes: [unCompte("amina", { role, centrale })], connecteComme: "amina" });
    await titre("Tableau de bord");
    expect(tuiles()).toEqual(attendues);
  });

  it("un écran fermé au rôle répond comme un écran inconnu, même par son adresse", async () => {
    await monter("/administration", { connecteComme: "amina" });
    await titre("Page introuvable");
  });

  it("dit quel écran est ouvert, dans la barre et dans l'onglet, et amène le curseur au contenu", async () => {
    const vue = vi.spyOn(Element.prototype, "scrollIntoView");
    await monter("/dons", { connecteComme: "amina" });
    await titre("Dons");
    expect(screen.getByRole("link", { name: "Financements" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(screen.getByRole("link", { name: "PTBA" }));
    await titre("PTBA");
    expect(screen.getByRole("link", { name: "PTBA" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Financements" })).not.toHaveAttribute("aria-current");
    await waitFor(() => expect(document.title).toContain("PTBA"));
    expect(screen.getByRole("main")).toHaveFocus();
    expect(vue).toHaveBeenLastCalledWith(expect.anything());
    expect(vue.mock.contexts.at(-1)).toBe(screen.getByRole("link", { name: "PTBA" }));
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])("Ctrl ou ⌘ + K cherche un écran, sans accent ni souris (%o)", async (touche) => {
    const m = await monter("/", { connecteComme: "amina" });
    await titre("Tableau de bord");
    fireEvent.keyDown(window, { key: "k", ...touche });
    const champ = await screen.findByRole("combobox", { name: "Rechercher un écran" });
    expect(champ).toHaveFocus();
    expect(await violations(m.rendu.container)).toEqual([]);
    expect(screen.queryByRole("option", { name: "Administration" })).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("option", { name: "Projets" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("decais");
    expect(within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Décaissements"]);
    await userEvent.keyboard("{Enter}");
    await titre("Décaissements");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("une recherche sans résultat le dit", async () => {
    await monter("/", { connecteComme: "amina" });
    await titre("Tableau de bord");
    await userEvent.click(screen.getByRole("button", { name: /Rechercher/ }));
    await userEvent.keyboard("zzz{Enter}");
    expect(screen.getByText("Aucun écran ne correspond.")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("change de thème avec le soleil et la lune, et le retient", async () => {
    await monter("/", { connecteComme: "amina" });
    await titre("Tableau de bord");
    const lune = screen.getByRole("button", { name: "Sombre" });
    const soleil = screen.getByRole("button", { name: "Clair" });
    await userEvent.click(lune);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(lune).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(soleil);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(soleil).toHaveAttribute("aria-pressed", "true");
    expect(lune).toHaveAttribute("aria-pressed", "false");
  });

  it("le bandeau hors réseau paraît quand le serveur ne répond plus, et s'efface à son retour", async () => {
    const m = await monter("/", { connecteComme: "amina" });
    await titre("Tableau de bord");
    m.serveur.panneReseau = true;
    await appeler("/dons").catch(() => undefined);
    expect(await screen.findByText(/Hors réseau/)).toBeInTheDocument();
    m.serveur.panneReseau = false;
    fireEvent(window, new Event("online"));
    await waitFor(() => expect(screen.queryByText(/Hors réseau/)).not.toBeInTheDocument());
  });
});

describe("mon compte", () => {
  it("change le mot de passe et renouvelle les codes de secours", async () => {
    await monter("/mon-compte", {
      comptes: [unCompte("amina", { role: "decideur", centrale: true, code: CODE_ATTENDU })],
      connecteComme: "amina",
    });
    await titre("Mon compte");
    await userEvent.type(screen.getByLabelText("Mot de passe actuel"), "motdepasse-solide");
    await userEvent.type(screen.getByLabelText("Nouveau mot de passe"), "quatre mots bien choisis");
    await userEvent.type(screen.getByLabelText(/^Nouveau mot de passe, une seconde fois/), "quatre mots bien choisis{Enter}");
    expect(await screen.findByText("Votre mot de passe est changé.")).toBeInTheDocument();
    expect(screen.getByLabelText("Nouveau mot de passe")).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "Créer de nouveaux codes" }));
    expect(await screen.findByText(CODES_SECOURS[0]!)).toBeInTheDocument();
  });

  it("ne propose pas de codes de secours à un rôle sans code", async () => {
    await monter("/mon-compte", { connecteComme: "amina" });
    await titre("Mon compte");
    expect(screen.queryByText("Codes de secours")).not.toBeInTheDocument();
  });
});

describe("accessibilité : axe-core ne trouve rien", () => {
  it.each(["/tableau-de-bord", "/mon-compte", "/nulle-part"])("%s", async (page) => {
    const compte = unCompte("amina", { role: "administrateur", centrale: true, code: CODE_ATTENDU });
    const m = await monter(page, { comptes: [compte], connecteComme: "amina" });
    await screen.findByRole("heading", { level: 1 });
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("la connexion, avec ses erreurs, puis le code", async () => {
    const m = await monter("/connexion?expiree=true", { comptes: [unCompte("amina", { code: CODE_ATTENDU })] });
    await titre("Connexion");
    await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await violations(m.rendu.container)).toEqual([]);
    await seConnecter();
    await titre("Code à usage unique");
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});
