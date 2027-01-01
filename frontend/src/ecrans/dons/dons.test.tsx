import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { aujourdhui } from "../../shared/dates";
import { violations } from "../../test/accessibilite";
import { DON, listesDons } from "../../test/dons";
import { capterTelechargements } from "../../test/fichiers";
import { monter, nettoyer } from "../../test/monter";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import type { Don } from "./donnees";

afterEach(() => {
  vi.restoreAllMocks();
  nettoyer();
});

const COMPTES = {
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true }),
  decideur: unCompte("decideur", { role: "decideur", centrale: true }),
  focal: unCompte("focal", { role: "point_focal", centrale: false }),
  // Gestionnaire, mais d'un ministère : il ne saisit pas les dons.
  gestionmin: unCompte("gestionmin", { role: "gestionnaire", centrale: false }),
};
type Qui = keyof typeof COMPTES;
type Reponses = Partial<Pick<FauxServeur, "listes" | "creations" | "modifications">>;

const ouvrir = (chemin: string, qui: Qui = "gestion", reponses: Reponses = {}) =>
  monter(chemin, { comptes: Object.values(COMPTES), connecteComme: qui, listes: listesDons(), ...reponses });
const fiche = async (vue = "", qui: Qui = "gestion", don: Don = DON, reponses: Reponses = {}) => {
  const m = await ouvrir(`/dons/${don.id}${vue && `?vue=${vue}`}`, qui, { listes: listesDons(don), ...reponses });
  await screen.findByRole("heading", { level: 1, name: don.intitule });
  await waitFor(() => expect(screen.queryByRole("status", { name: "Chargement en cours" })).not.toBeInTheDocument());
  return m;
};
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");
const bouton = (name: string | RegExp) => screen.getByRole("button", { name });
const absent = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const champ = (nom: string) => within(screen.getByRole("form")).getByLabelText(nom, { selector: "input, select" });
const remplir = async (nom: string, valeur: string) => {
  await userEvent.clear(champ(nom));
  await userEvent.type(champ(nom), valeur);
};
const valider = () => userEvent.click(bouton("Enregistrer"));
/** Le texte d'un chiffre clé, sans espaces. */
const chiffre = (nom: string) => screen.getAllByText(nom, { selector: "dt" })[0]!.nextElementSibling!.textContent!.replace(/\s/g, "");
const UUID = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4/) as string;

describe("la liste des dons", () => {
  it("montre les colonnes du plan, et chaque montant avec sa devise", async () => {
    await ouvrir("/dons");
    const ligne = await screen.findByTestId("ligne");
    const cellules = Object.fromEntries(
      within(ligne).getAllByRole("cell").map((c) => [c.getAttribute("data-label"), c.textContent!.replace(/\s/g, "")]),
    );
    await waitFor(() => expect(screen.getByRole("columnheader", { name: "Montant" })).toBeInTheDocument());
    expect(cellules).toEqual({
      Code: "DON-1",
      Donateur: "Fondsfictif",
      Intitulé: "Eaupotable",
      Montant: "1000,00USD",
      Reçu: "600,00USD",
      Réparti: "700,00USD",
      "Décaissé": "50,50USD",
      "UGP en charge": "UGPEau",
      "Agence d'exécution": "Nonrenseigné",
      Début: "10/01/2026",
      Fin: "31/12/2027",
      État: "Actif",
    });
  });

  it("filtre la liste par état, et emporte le filtre dans le classeur", async () => {
    const noms = capterTelechargements();
    const listes = listesDons(DON, { "/exports/dons.xlsx": () => ({ corps: {} }) });
    const m = await ouvrir("/dons", "gestion", { listes });
    await screen.findByTestId("ligne");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "État" }), "actif");
    await waitFor(() => {
      const appels = m.serveur.appels.filter((appel) => appel.url.startsWith("/api/dons"));
      expect(appels.at(-1)?.url).toContain("filtre.statut=actif");
    });
    await userEvent.click(bouton("Exporter Excel : Dons"));
    await waitFor(() => expect(noms).toHaveLength(1));
    expect(m.serveur.appels.some((appel) => appel.url === "/api/exports/dons.xlsx?filtre.statut=actif")).toBe(true);
  });

  it("un filtre sans résultat le dit, et s'efface d'un clic", async () => {
    const listes = listesDons(DON, {
      "/dons": (recherche) => ({ corps: recherche.get("filtre.statut") === "clos" ? { lignes: [], total: 0 } : { lignes: [DON], total: 1 } }),
    });
    const m = await ouvrir("/dons", "gestion", { listes });
    await screen.findByTestId("ligne");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "État" }), "clos");
    expect(await screen.findByText("Aucun résultat avec ces filtres.")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Effacer les filtres" })[0]!);
    expect(await screen.findByTestId("ligne")).toBeInTheDocument();
    await waitFor(() => {
      const appels = m.serveur.appels.filter((appel) => appel.url.startsWith("/api/dons"));
      expect(appels.at(-1)?.url).not.toContain("filtre.statut");
    });
  });

  it("dit à un ministère que les chiffres ne sont que sa part, et ne lui offre aucune saisie", async () => {
    await ouvrir("/dons", "focal");
    expect(await screen.findByRole("columnheader", { name: "Réparti (votre part)" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Décaissé (votre part)" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Réparti" })).not.toBeInTheDocument();
    absent("Nouveau don");
  });

  it.each(["decideur", "gestionmin"] as const)("n'offre pas de saisie à : %s", async (qui) => {
    await ouvrir("/dons", qui);
    await screen.findByTestId("ligne");
    absent("Nouveau don");
  });

  it("vide : dit quoi faire à qui peut le faire, et seulement à lui", async () => {
    const vide = { listes: listesDons(DON, { "/dons": () => ({ corps: { lignes: [], total: 0 } }) }) };
    const m = await ouvrir("/dons", "gestion", vide);
    expect(await screen.findByText(/créez le premier avec « Nouveau don »/)).toBeInTheDocument();
    m.rendu.unmount();
    nettoyer();
    await ouvrir("/dons", "focal", vide);
    expect(await screen.findByText("Aucun don ne finance encore un projet de votre ministère.")).toBeInTheDocument();
  });

  it("n'a aucune violation d'accessibilité, saisie ouverte", async () => {
    const m = await ouvrir("/dons");
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouveau don"));
    await screen.findByRole("form");
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

describe("un don né d'un dossier", () => {
  const NE: Don = { ...DON, statut: "brouillon", dossier_id: "55555555-5555-4555-8555-555555555555", sans_dossier_motif: "" };

  it("renvoie au dossier, et ne laisse pas corriger les valeurs de la convention", async () => {
    await fiche("", "gestion", NE);
    expect(screen.getByRole("link", { name: "Voir le dossier" })).toHaveAttribute("href", `/dons/dossiers/${NE.dossier_id}`);
    expect(screen.getByText(/s'activera quand son dossier/)).toBeInTheDocument();
    await userEvent.click(bouton("Modifier"));
    expect(champ("Intitulé")).toBeInTheDocument();
    expect(within(screen.getByRole("form")).queryByLabelText("Montant")).not.toBeInTheDocument();
  });
});

describe("la saisie d'un don", () => {
  async function saisir(creations: FauxServeur["creations"]) {
    const m = await ouvrir("/dons", "gestion", { creations });
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouveau don"));
    expect(champ("Code")).toHaveFocus();
    await userEvent.type(champ("Code"), "DON-2");
    await userEvent.type(champ("Intitulé"), "Écoles");
    await userEvent.type(champ("Pourquoi sans dossier de financement"), "Don direct");
    await userEvent.click(champ("Donateur"));
    await userEvent.click(await screen.findByRole("option", { name: "FF — Fonds fictif" }));
    await userEvent.selectOptions(champ("Devise"), "USD");
    await userEvent.type(champ("Montant"), "1 250,5");
    await userEvent.type(champ("Début"), "2026-01-01");
    await userEvent.type(champ("Fin"), "2027-01-01");
    return m;
  }

  it("envoie un identifiant choisi par l'écran, le donateur et un montant exact, puis ouvre la fiche", async () => {
    const m = await saisir({ "/dons": () => ({ statut: 201, corps: DON }) });
    await valider();
    await screen.findByRole("heading", { level: 1, name: DON.intitule });
    expect(m.routeur.state.location.pathname).toBe(`/dons/${DON.id}`);
    expect(ecrits(m).map((a) => a.corps)).toEqual([
      {
        id: UUID,
        code: "DON-2",
        intitule: "Écoles",
        sans_dossier_motif: "Don direct",
        donateur_id: DON.donateur_id,
        nature: "financier",
        devise: "USD",
        montant_initial: "1250.5",
        date_debut: "2026-01-01",
        date_fin: "2027-01-01",
      },
    ]);
  });

  it("montre un montant refusé sous son champ, et garde le même identifiant à l'essai suivant", async () => {
    let essais = 0;
    const m = await saisir({
      "/dons": () =>
        ++essais === 1 ? { statut: 422, corps: { code: "SAISIE_INVALIDE", message: "Trop de décimales.", champ: "montant_initial" } } : { statut: 201, corps: DON },
    });
    await valider();
    await waitFor(() => expect(champ("Montant")).toHaveAccessibleDescription("Trop de décimales."));
    expect(champ("Montant")).toHaveFocus();
    await valider();
    await screen.findByRole("heading", { level: 1, name: DON.intitule });
    const [un, deux] = ecrits(m).map((a) => (a.corps as { id: string }).id);
    expect(un).toBe(deux);
  });

  it("ne propose que les donateurs actifs", async () => {
    const m = await ouvrir("/dons");
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouveau don"));
    await userEvent.click(champ("Donateur"));
    await screen.findByRole("option", { name: "FF — Fonds fictif" });
    expect(screen.queryByRole("option", { name: /Banque fictive/ })).not.toBeInTheDocument();
    expect(m.serveur.appels.some((a) => a.url === "/api/donateurs?actif=1")).toBe(true);
  });

  it("sans les devises, le dit au lieu d'offrir une liste vide", async () => {
    await ouvrir("/dons", "gestion", { listes: listesDons(DON, { "/devises": () => ({ statut: 409, corps: { code: "X", message: "Devises illisibles." } }) }) });
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouveau don"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Devises illisibles.");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});

describe("la fiche d'un don : chiffres clés", () => {
  it("calcule reste à recevoir, non réparti et disponible comme le plan", async () => {
    await fiche();
    expect(chiffre("Montant")).toBe("1000,00USD");
    expect(chiffre("Reste à recevoir")).toBe("400,00USD");
    expect(chiffre("Non réparti")).toBe("300,00USD");
    expect(chiffre("Disponible")).toBe("399,50USD"); // 600 − 150 − 50,50
    expect(screen.getByText(/initialement le 30\/06\/2027/)).toBeInTheDocument();
  });

  it("à un ministère, montre « Votre part », jamais un « disponible » qui serait faux", async () => {
    await fiche("", "focal");
    expect(screen.getByRole("heading", { name: "Votre part" })).toBeInTheDocument();
    expect(chiffre("En cours de paiement")).toBe("150,00USD");
    for (const nom of ["Disponible", "Non réparti"]) expect(screen.queryByText(nom)).not.toBeInTheDocument();
    expect(screen.getByText(/Seuls vos projets sont listés/)).toBeInTheDocument();
  });

  it("un franc n'a pas de centimes", async () => {
    await fiche("", "gestion", { ...DON, devise: "DJF" });
    await waitFor(() => expect(chiffre("Montant")).toBe("1000DJF"));
  });

  it("un don introuvable le dit, avec un retour", async () => {
    await ouvrir("/dons/inconnu", "focal", { listes: listesDons(DON, { "/dons/inconnu": () => ({ statut: 404, corps: { code: "INTROUVABLE", message: "Élément introuvable." } }) }) });
    expect(await screen.findByRole("alert")).toHaveTextContent("Élément introuvable.");
    expect(screen.getByRole("link", { name: "Retour aux dons" })).toBeInTheDocument();
  });
});

describe("la fiche d'un don : états", () => {
  const brouillon: Don = { ...DON, statut: "brouillon" };
  const etat = `/dons/${DON.id}/etat`;

  it("n'offre que les gestes permis dans l'état du don", async () => {
    const attendus: [Don["statut"], string[]][] = [
      ["brouillon", ["Modifier", "Activer", "Annuler le don"]],
      ["actif", ["Suspendre", "Clore"]],
      ["suspendu", ["Reprendre", "Clore"]],
      ["clos", []],
      ["annule", []],
    ];
    const tous = ["Modifier", "Activer", "Annuler le don", "Suspendre", "Reprendre", "Clore"];
    for (const [statut, gestes] of attendus) {
      const m = await fiche("", "gestion", { ...DON, statut });
      expect(tous.filter((name) => screen.queryByRole("button", { name }))).toEqual(tous.filter((g) => gestes.includes(g)));
      m.rendu.unmount();
      nettoyer();
    }
  });

  it("personne d'autre que la gestion centrale ne voit ces gestes", async () => {
    for (const qui of ["decideur", "focal", "gestionmin"] as const) {
      const m = await fiche("versements", qui);
      for (const name of ["Suspendre", "Clore", "Prévoir un versement", /Corriger/, /Enregistrer la réception/]) absent(name);
      m.rendu.unmount();
      nettoyer();
    }
  });

  it("activer demande confirmation, puis le dit", async () => {
    let statut: Don["statut"] = "brouillon";
    const m = await fiche("", "gestion", brouillon, {
      listes: listesDons(brouillon, { [`/dons/${DON.id}`]: () => ({ corps: { ...DON, statut } }) }),
      creations: { [etat]: (c) => ({ corps: { ...DON, statut: (statut = c.etat as Don["statut"]) } }) },
    });
    await userEvent.click(bouton("Activer"));
    const question = screen.getByRole("alertdialog", { name: "Activer ce don ?" });
    expect(within(question).getByRole("button", { name: "Non, revenir" })).toHaveFocus();
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.click(within(question).getByRole("button", { name: "Activer" }));
    expect(await screen.findByText("Don activé.")).toBeInTheDocument();
    expect(await screen.findByText("Actif")).toBeInTheDocument();
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ etat: "actif" }]);
  });

  it("sans convention jointe, montre le motif du serveur et reste en brouillon", async () => {
    await fiche("", "gestion", brouillon, {
      creations: { [etat]: () => ({ statut: 422, corps: { code: "CONVENTION_ABSENTE", message: "Joignez la convention signée avant d'activer le don.", champ: "etat" } }) },
    });
    await userEvent.click(bouton("Activer"));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Activer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Joignez la convention signée");
    expect(screen.getByText("Brouillon")).toBeInTheDocument();
  });

  it("sans date de signature, dit quoi renseigner sans rien envoyer", async () => {
    const m = await fiche("", "gestion", { ...brouillon, date_signature: null });
    await userEvent.click(bouton("Activer"));
    expect(screen.getByRole("alert")).toHaveTextContent("date de signature");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(ecrits(m)).toHaveLength(0);
  });

  it("Échap renonce et rend le curseur au bouton", async () => {
    const m = await fiche();
    await userEvent.click(bouton("Clore"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(bouton("Clore")).toHaveFocus();
    expect(ecrits(m)).toHaveLength(0);
  });

  it("un brouillon se modifie : prérempli, le donateur nommé, une date vidée part vide", async () => {
    const m = await fiche("", "gestion", brouillon, { modifications: { [`/dons/${DON.id}`]: (c) => ({ corps: { ...brouillon, ...c } }) } });
    await userEvent.click(bouton("Modifier"));
    await waitFor(() => expect(champ("Devise")).toHaveValue("USD"));
    expect(champ("Donateur")).toHaveValue("Fonds fictif");
    expect(champ("Montant")).toHaveValue("900");
    await remplir("Montant", "950,25");
    await userEvent.clear(champ("Date de signature"));
    await valider();
    expect(await screen.findByText("Don modifié.")).toBeInTheDocument();
    const [envoi] = ecrits(m);
    expect(envoi?.methode).toBe("PATCH");
    expect(envoi?.corps).toMatchObject({ donateur_id: DON.donateur_id, montant_initial: "950.25", date_signature: null });
    expect(envoi?.corps).not.toHaveProperty("id");
  });
});

describe("la fiche d'un don : onglets", () => {
  it("se parcourent aux flèches, et l'onglet reste dans l'adresse", async () => {
    const m = await fiche();
    screen.getByRole("tab", { name: "Répartition" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Versements" })).toHaveFocus();
    await waitFor(() => expect(m.routeur.state.location.search).toMatchObject({ vue: "versements" }));
    expect(screen.getByRole("tab", { name: "Versements" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Documents" })).toHaveFocus();
  });

  it.each(["repartition", "versements", "avenants", "obligations", "documents"])("sans violation d'accessibilité : %s", async (vue) => {
    const m = await fiche(vue);
    await screen.findByRole("table");
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("répartition : les projets financés", async () => {
    await fiche();
    expect(await screen.findByText("P-1 — Forages")).toBeInTheDocument();
  });
});

describe("les versements", () => {
  const ligne = (numero: number) => screen.getAllByTestId("ligne")[numero - 1]!;

  it("dit l'état de chacun en un mot, et n'offre que le geste qui a un sens", async () => {
    await fiche("versements");
    await screen.findByRole("table");
    expect([1, 2, 3, 4].map((n) => within(ligne(n)).getAllByRole("cell")[6]!.textContent)).toEqual(["Reçu", "En retard", "Prévu", "Correction"]);
    expect([1, 2, 3, 4].map((n) => within(ligne(n)).queryByRole("button")?.textContent)).toEqual([
      "Corriger",
      "Enregistrer la réception",
      "Enregistrer la réception",
      undefined,
    ]);
  });

  it("un don clos ne reçoit et ne corrige plus rien", async () => {
    await fiche("versements", "gestion", { ...DON, statut: "clos" });
    await screen.findByRole("table");
    for (const name of ["Prévoir un versement", /Corriger/, /Enregistrer la réception/]) absent(name);
  });

  it("la réception propose le montant prévu et la date du jour", async () => {
    const m = await fiche("versements", "gestion", DON, { creations: { "/versements/v2/reception": () => ({ corps: {} }) } });
    await screen.findByRole("table");
    await userEvent.click(bouton("Enregistrer la réception du versement 2"));
    expect(champ("Date de réception")).toHaveFocus();
    expect(champ("Montant reçu (USD)")).toHaveValue("250,5");
    await valider();
    expect(await screen.findByText("Réception du versement 2 enregistrée.")).toBeInTheDocument();
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ date_recue: aujourdhui(), montant_recu: "250.5" }]);
  });

  it("corriger exige un motif, puis envoie un identifiant et le montant à retirer", async () => {
    const m = await fiche("versements", "gestion", DON, { creations: { "/versements/v1/regularisation": () => ({ statut: 201, corps: {} }) } });
    await screen.findByRole("table");
    await userEvent.click(bouton("Corriger le versement 1"));
    await userEvent.type(champ("Montant à retirer (USD)"), "100");
    await valider();
    expect(champ("Motif")).toHaveAccessibleDescription("Ce champ est obligatoire.");
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.type(champ("Motif"), "Erreur de saisie");
    await valider();
    expect(await screen.findByText("Correction du versement 1 enregistrée.")).toBeInTheDocument();
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ id: UUID, montant: "100", motif: "Erreur de saisie", date_recue: aujourdhui() }]);
  });

  it("une correction refusée montre le motif du serveur et garde la saisie", async () => {
    await fiche("versements", "gestion", DON, {
      creations: {
        "/versements/v1/regularisation": () => ({ statut: 422, corps: { code: "RECU_INFERIEUR_AUX_ENGAGEMENTS", message: "La correction laisserait moins d'argent reçu que d'argent engagé." } }),
      },
    });
    await screen.findByRole("table");
    await userEvent.click(bouton("Corriger le versement 1"));
    await userEvent.type(champ("Montant à retirer (USD)"), "600");
    await userEvent.type(champ("Motif"), "Erreur");
    await valider();
    expect(await screen.findByRole("alert")).toHaveTextContent("moins d'argent reçu");
    expect(champ("Motif")).toHaveValue("Erreur");
  });

  it("prévoir un versement relit la liste et les chiffres clés", async () => {
    const m = await fiche("versements", "gestion", DON, { creations: { [`/dons/${DON.id}/versements`]: () => ({ statut: 201, corps: {} }) } });
    await screen.findByRole("table");
    const lectures = (fin: string) => m.serveur.appels.filter((a) => a.methode === "GET" && a.url.endsWith(fin)).length;
    const avant = [lectures("/versements"), lectures(DON.id)];
    await userEvent.click(bouton("Prévoir un versement"));
    await userEvent.type(champ("Date prévue"), "2027-01-01");
    await userEvent.type(champ("Montant prévu (USD)"), "10");
    await valider();
    await screen.findByText("Versement prévu.");
    await waitFor(() => expect([lectures("/versements"), lectures(DON.id)]).toEqual(avant.map((n) => n + 1)));
    // Le compte rendu disparaît quand on change d'onglet.
    await userEvent.click(screen.getByRole("tab", { name: "Avenants" }));
    expect(screen.queryByText("Versement prévu.")).not.toBeInTheDocument();
  });
});

describe("avenants, obligations et documents", () => {
  it("un avenant part de la valeur et de la fin actuelles du don", async () => {
    const m = await fiche("avenants", "gestion", DON, { creations: { [`/dons/${DON.id}/avenants`]: () => ({ statut: 201, corps: {} }) } });
    await screen.findByRole("table");
    await userEvent.click(bouton("Nouvel avenant"));
    expect(champ("Nouveau montant total (USD)")).toHaveValue("1000");
    expect(champ("Nouvelle date de fin")).toHaveValue("2027-12-31");
    await remplir("Nouveau montant total (USD)", "1500");
    await userEvent.type(champ("Motif"), "Phase 2");
    await valider();
    expect(await screen.findByText("Avenant enregistré.")).toBeInTheDocument();
    expect(ecrits(m)[0]?.corps).toEqual({ id: UUID, date_avenant: aujourdhui(), montant: "1500", date_fin: "2027-12-31", motif: "Phase 2" });
  });

  it("un avenant sous le montant réparti est refusé avec son motif", async () => {
    await fiche("avenants", "gestion", DON, {
      creations: { [`/dons/${DON.id}/avenants`]: () => ({ statut: 422, corps: { code: "MONTANT_INFERIEUR_AUX_ALLOCATIONS", message: "Le nouveau montant est inférieur à ce qui est déjà réparti." } }) },
    });
    await screen.findByRole("table");
    await userEvent.click(bouton("Nouvel avenant"));
    await remplir("Nouveau montant total (USD)", "10");
    await userEvent.type(champ("Motif"), "Baisse");
    await valider();
    expect(await screen.findByRole("alert")).toHaveTextContent("déjà réparti");
  });

  it("un brouillon n'a pas d'avenant : il se modifie", async () => {
    await fiche("avenants", "gestion", { ...DON, statut: "brouillon" });
    absent("Nouvel avenant");
  });

  it("une obligation se marque remplie, même quand le don est clos", async () => {
    const m = await fiche("obligations", "gestion", { ...DON, statut: "clos" }, { modifications: { "/obligations/o1": () => ({ corps: {} }) } });
    await screen.findByRole("table");
    expect(screen.getByText("En retard")).toBeInTheDocument();
    expect(screen.getByText("Remplie le 15/01/2026")).toBeInTheDocument();
    await userEvent.click(bouton("Marquer remplie : Rapport annuel"));
    await valider();
    expect(await screen.findByText("Obligation marquée remplie.")).toBeInTheDocument();
    expect(ecrits(m)[0]).toMatchObject({ methode: "PATCH", corps: { remplie_le: aujourdhui() } });
  });

  it("joindre la convention : type proposé, fichier et don envoyés", async () => {
    const m = await fiche("documents", "gestion", { ...DON, statut: "brouillon" }, { creations: { "/documents": () => ({ statut: 201, corps: {} }) } });
    await userEvent.click(bouton("Joindre un document"));
    expect(champ("Type")).toHaveValue("convention");
    await userEvent.click(bouton("Joindre"));
    expect(champ("Fichier")).toHaveAccessibleDescription(/Choisissez un fichier\./);
    expect(ecrits(m)).toHaveLength(0);
    const pdf = new File(["%PDF-1.4"], "convention.pdf", { type: "application/pdf" });
    await userEvent.upload(champ("Fichier"), pdf);
    await userEvent.click(bouton("Joindre"));
    expect(await screen.findByText("Document joint.")).toBeInTheDocument();
    expect(ecrits(m)[0]?.corps).toMatchObject({ id: UUID, type: "convention", don_id: DON.id });
    expect((ecrits(m)[0]?.corps as { fichier: File }).fichier.name).toBe("convention.pdf");
  });

  it("un fichier trop gros est arrêté avant l'envoi ; un refus du serveur se lit sous le champ", async () => {
    const m = await fiche("documents", "gestion", DON, {
      creations: { "/documents": () => ({ statut: 422, corps: { code: "FICHIER_INFECTE", message: "Ce fichier a été refusé par l'analyse antivirus.", champ: "fichier" } }) },
    });
    await userEvent.click(bouton("Joindre un document"));
    const gros = new File(["x"], "gros.pdf", { type: "application/pdf" });
    Object.defineProperty(gros, "size", { value: 11 * 1024 * 1024 });
    await userEvent.upload(champ("Fichier"), gros);
    await userEvent.click(bouton("Joindre"));
    expect(champ("Fichier")).toHaveAccessibleDescription(/dépasse 10 Mo/);
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.upload(champ("Fichier"), new File(["%PDF-1.4"], "petit.pdf", { type: "application/pdf" }));
    await userEvent.click(bouton("Joindre"));
    await waitFor(() => expect(champ("Fichier")).toHaveAccessibleDescription(/antivirus/));
  });

  it("un document se télécharge sous son vrai nom, accents compris, par un lecteur aussi", async () => {
    const noms = capterTelechargements();
    await fiche("documents", "focal", DON, { listes: listesDons(DON, { "/documents/p1": () => ({ corps: {} }) }) });
    expect(await screen.findByText("2,5 Mo")).toBeInTheDocument();
    absent("Joindre un document");
    await userEvent.click(bouton("Télécharger Convention signée.pdf"));
    await waitFor(() => expect(noms).toEqual(["Convention signée.pdf"]));
  });
});

describe("les donateurs", () => {
  it("se créent et se modifient ; le curseur reste sur ce qui vient d'être fait", async () => {
    const m = await ouvrir("/dons/donateurs", "gestion", {
      creations: { "/donateurs": (c) => ({ statut: 201, corps: c }) },
      modifications: { [`/donateurs/${DON.donateur_id}`]: (c) => ({ corps: c }) },
    });
    await screen.findByRole("table");
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(bouton("Nouveau donateur"));
    await userEvent.type(champ("Code"), "ON");
    await userEvent.type(champ("Nom"), "ONG fictive");
    await userEvent.selectOptions(champ("Type"), "ong");
    await valider();
    expect(await screen.findByText("ONG fictive enregistré.")).toBeInTheDocument();
    expect(ecrits(m)[0]?.corps).toEqual({ id: UUID, code: "ON", nom: "ONG fictive", type: "ong", actif: true });

    await userEvent.click(bouton("Modifier Fonds fictif"));
    await userEvent.clear(champ("Pays"));
    await userEvent.click(champ("Proposé pour les nouveaux dons"));
    await valider();
    await screen.findByText("Fonds fictif enregistré.");
    expect(ecrits(m)[1]?.corps).toEqual({ code: "FF", nom: "Fonds fictif", type: "fondation", pays: null, contact: "", actif: false });
  });

  it("un ministère les lit sans pouvoir les changer", async () => {
    await ouvrir("/dons/donateurs", "focal");
    await screen.findByRole("table");
    absent("Nouveau donateur");
    absent(/^Modifier/);
  });
});
