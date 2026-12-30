import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { DON } from "../../test/dons";
import { capterTelechargements } from "../../test/fichiers";
import { monter, nettoyer } from "../../test/monter";
import { PROJET } from "../../test/projets";
import { ACTIVITES, AN, BROUILLON, detail, EUROS, listesPtba, PLAN } from "../../test/ptba";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import type { DetailPtba } from "./donnees";
import { anneesProposees } from "./donnees";

afterEach(() => {
  vi.restoreAllMocks();
  nettoyer();
});

const COMPTES = {
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true }),
  decideur: unCompte("decideur", { role: "decideur", centrale: true }),
  focal: unCompte("focal", { role: "point_focal" }),
  autre: unCompte("autre", { role: "point_focal", entite_id: "e-autre" }),
  lecteur: unCompte("lecteur", { role: "lecteur" }),
};
type Qui = keyof typeof COMPTES;
type Reponses = Partial<Pick<FauxServeur, "listes" | "creations" | "modifications" | "suppressions">>;

const BROUILLON_PLEIN = detail(BROUILLON, { comparee_a: 1 });
const DEUX = [BROUILLON_PLEIN, detail(PLAN)];
const ouvrir = async (versions: DetailPtba[], qui: Qui = "focal", reponses: Reponses = {}, suite = "") => {
  const m = await monter(`/ptba?projet=${PROJET.id}${suite}`, { comptes: Object.values(COMPTES), connecteComme: qui, listes: listesPtba(versions), ...reponses });
  await screen.findByRole("heading", { level: 1, name: `PTBA ${AN}` });
  if (versions[0]?.activites.length) await screen.findByRole("table");
  return m;
};
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");
const bouton = (name: string | RegExp) => screen.getByRole("button", { name });
const absent = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const cellule = (nom: string) => screen.getByLabelText(nom);
const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");
const cellules = (ligne: HTMLElement) =>
  Object.fromEntries([...ligne.querySelectorAll("td[data-label]")].map((c) => [c.getAttribute("data-label"), net(c.textContent)]));
const reecrire = async (nom: string, valeur: string) => {
  await userEvent.clear(cellule(nom));
  await userEvent.type(cellule(nom), valeur);
};

describe("la liste des plans", () => {
  it("groupe les plans par projet, dépliables : ministère, nombre de plans, puis versions et états", async () => {
    const m = await monter("/ptba", { comptes: Object.values(COMPTES), connecteComme: "decideur", listes: listesPtba(DEUX) });
    const nom = await screen.findByText("P-1 — Forages ruraux");
    const groupe = nom.closest("details")!;
    // Fermé par défaut : le résumé dit l'essentiel, le détail s'ouvre au besoin.
    expect(groupe.open).toBe(false);
    expect(net(groupe.querySelector("summary")!.textContent)).toBe("P-1 — Forages ruraux Ministère de l'Environnement 2 plans");
    await userEvent.click(nom);
    expect(groupe.open).toBe(true);
    const liens = within(groupe).getAllByRole("link");
    expect(liens.map((lien) => net(lien.textContent))).toEqual([`PTBA ${AN}, version 2`, `PTBA ${AN}, version 1`]);
    expect(net(groupe.textContent)).toContain("Brouillon");
    expect(net(groupe.textContent)).toContain("Approuvé");
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(liens[0]!);
    await screen.findByRole("heading", { level: 1, name: `PTBA ${AN}` });
    expect(m.routeur.state.location.search).toMatchObject({ projet: PROJET.id, annee: AN, version: 2 });
  });

  it("un même projet ne fait qu'un groupe, même avec plusieurs années", async () => {
    const autre = detail({ ...PLAN, id: "99999999-9999-4999-8999-999999999993", annee: AN - 1, version: 1, statut: "remplace" });
    await monter("/ptba", { comptes: Object.values(COMPTES), connecteComme: "decideur", listes: listesPtba([...DEUX, autre]) });
    const nom = await screen.findByText("P-1 — Forages ruraux");
    await userEvent.click(nom);
    const groupe = nom.closest("details")!;
    expect(within(groupe).getAllByRole("link").map((lien) => net(lien.textContent))).toEqual([
      `PTBA ${AN}, version 2`,
      `PTBA ${AN}, version 1`,
      `PTBA ${AN - 1}, version 1`,
    ]);
  });

  it("choisir un projet ouvre son plan, même s'il n'en a pas encore", async () => {
    await monter("/ptba", { comptes: Object.values(COMPTES), connecteComme: "focal", listes: listesPtba([]) });
    await screen.findByText(/Aucun PTBA n'est encore préparé/);
    await userEvent.click(screen.getByLabelText("Ouvrir le plan d'un projet", { selector: "input" }));
    await userEvent.click(await screen.findByRole("option", { name: /P-1/ }));
    expect(await screen.findByText(new RegExp(`Aucun PTBA n'est préparé pour ${AN}`))).toBeInTheDocument();
  });

  it("un projet mal écrit dans l'adresse ramène à la liste, sans l'envoyer au serveur", async () => {
    const m = await monter("/ptba?projet=../moi&annee=abc", { comptes: Object.values(COMPTES), connecteComme: "focal", listes: listesPtba([]) });
    await screen.findByRole("heading", { level: 1, name: "PTBA" });
    expect(m.serveur.appels.some((a) => a.url.includes(".."))).toBe(false);
  });
});

describe("le Gantt des activités", () => {
  it("une ligne par activité, l'état et les trimestres en texte, la barre du premier au dernier trimestre", async () => {
    const m = await ouvrir(DEUX);
    await userEvent.click(screen.getByRole("tab", { name: "Gantt des activités" }));
    const lignes = await screen.findAllByTestId("gantt-ligne");
    expect(lignes).toHaveLength(2);
    expect(net(lignes[0]!.textContent)).toContain("1. Forer");
    expect(net(lignes[0]!.textContent)).toContain("En retard");
    expect(net(lignes[0]!.textContent)).toContain("DON-1 · T1 à T2");
    expect(net(lignes[1]!.textContent)).toContain("2. Former");
    expect(net(lignes[1]!.textContent)).toContain("Non commencé");
    expect(net(lignes[1]!.textContent)).toContain("DON-E · T4 ·");
    const barre = lignes[0]!.querySelector<HTMLElement>(".gantt__barre")!;
    expect(barre.className).toContain("gantt__barre--en_retard");
    expect(lignes[1]!.querySelector<HTMLElement>(".gantt__barre")!.className).toContain("gantt__barre--non_commence");
    expect(m.routeur.state.location.search).toMatchObject({ vue: "gantt" });
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(/Trimestre en cours : T/)).toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(screen.getByRole("tab", { name: "Tableau" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});

describe("l'année et la version", () => {
  it("propose les années du projet, celles qui ont un plan, la courante et la suivante", () => {
    expect(anneesProposees("2024-05-01", "2025-02-01", [{ ...PLAN, annee: 2030 }], 2026)).toEqual([2030, 2027, 2026, 2025, 2024]);
  });

  it("ouvre la plus récente ; une ancienne reste consultable, sans se modifier", async () => {
    const m = await ouvrir(DEUX);
    expect(screen.getByLabelText("Version")).toHaveValue("2");
    await userEvent.selectOptions(screen.getByLabelText("Version"), "1");
    await screen.findByText(/C'est le plan en vigueur/);
    expect(m.routeur.state.location.search).toMatchObject({ version: 1 });
    expect(screen.queryByLabelText("Budget prévu, activité 1")).not.toBeInTheDocument();
    absent("Réviser"); // une version est déjà en préparation
    await userEvent.selectOptions(screen.getByLabelText("Année"), String(AN + 1));
    await screen.findByText(new RegExp(`Aucun PTBA n'est préparé pour ${AN + 1}`));
  });
});

describe("le tableau", () => {
  it("a les colonnes du plan, dans la devise de chaque don", async () => {
    await ouvrir([detail(PLAN)]);
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "N°", "Activité", "Responsable", "Don", "Trimestre", "Budget prévu", "Décaissé", "Dépense attendue", "Reste", "% dépensé", "% réalisé", "État",
    ]);
    const [premiere] = screen.getAllByTestId("activite");
    await waitFor(() => expect(cellules(premiere!)["Budget prévu"]).toBe("1 000,00USD"));
    expect(cellules(premiere!)).toMatchObject({ Activité: "ForerComposante : 1. Infrastructures. Importance : 3.", Don: "DON-1", Trimestre: "T1 à T2", Décaissé: "100,00USD", "% dépensé": "10,0 %", "Dépense attendue": "400,00USD", "% réalisé": "40,0 %8 sur 20 forages", État: "En retard" });
  });

  it("signale la ligne payée plus que réalisée, et elle seule", async () => {
    await ouvrir([detail(PLAN, { activites: [{ ...ACTIVITES[0]!, paye_plus_que_realise: true }, ACTIVITES[1]!] })]);
    const [premiere, seconde] = screen.getAllByTestId("activite");
    expect(within(premiere!).getByText("Payé plus que réalisé")).toBeInTheDocument();
    expect(within(seconde!).queryByText("Payé plus que réalisé")).not.toBeInTheDocument();
  });

  it("dit l'engagé avec le reste, au clavier comme aux lecteurs d'écran", async () => {
    await ouvrir([detail(PLAN)]);
    const repere = bouton(/^Reste, Forer : 650,00.?USD$/);
    repere.focus();
    expect(repere).toHaveFocus();
    expect(net(document.getElementById(repere.getAttribute("aria-describedby")!)!.textContent)).toBe("Déjà engagé, non payé : 250,00USD");
  });

  it("totalise par devise, puis en devise de référence", async () => {
    await ouvrir([detail(PLAN)]);
    const totaux = screen.getAllByTestId("total");
    expect(totaux.map((x) => within(x).getByRole("rowheader").textContent)).toEqual(["Total USD", "Total EUR", "Total converti en DJF"]);
    await waitFor(() => expect(cellules(totaux[2]!)).toMatchObject({ "Budget prévu": "237 821DJF", "% dépensé": "7,5 %", "% réalisé": "29,9 %" }));
  });

  it("un taux manquant se dit, sans total inventé", async () => {
    await ouvrir([detail(PLAN, { total_reference: null, taux_manquant: true })]);
    expect(screen.getAllByTestId("total")).toHaveLength(2);
    expect(screen.getByText(/le taux de change d'une devise manque/)).toBeInTheDocument();
  });

  it("une révision signale en texte l'ajouté, le modifié et le retiré", async () => {
    const activites = [
      { ...ACTIVITES[0]!, changement: "modifiee" as const, avant: { budget: "900.00", devise: "USD", don_code: "DON-1", trimestre_fin: 4 } },
      { ...ACTIVITES[1]!, changement: "ajoutee" as const },
    ];
    await ouvrir([detail({ ...BROUILLON, statut: "soumis", soumis_le: "2026-02-01T09:00:00Z" }, { activites, comparee_a: 1, retirees: [{ ...ACTIVITES[0]!, id: "x", intitule: "Clôturer" }] }), detail(PLAN)], "decideur");
    await waitFor(() => expect(net(screen.getAllByTestId("activite")[0]!.textContent)).toContain("Modifiée. Avant : trimestre T1 à T4 ; budget 900,00 USD"));
    expect(within(screen.getAllByTestId("activite")[1]!).getByText("Ajoutée")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Retirées par rapport à la version 1" })).toBeInTheDocument();
    expect(net(screen.getByText(/Clôturer/).textContent)).toBe("Clôturer (DON-1, 1 000,00 USD)");
    expect(screen.getByText(/La version 1 reste en vigueur/)).toBeInTheDocument();
  });

  it("s'exporte en Excel", async () => {
    const noms = capterTelechargements();
    const m = await ouvrir([detail(PLAN)], "lecteur", { listes: listesPtba([detail(PLAN)], { "/exports/ptba.xlsx": () => ({ corps: {} }) }) });
    await userEvent.click(bouton("Exporter Excel"));
    await waitFor(() => expect(noms).toHaveLength(1));
    expect(m.serveur.appels.at(-1)?.url).toBe(`/api/exports/ptba.xlsx?ptba=${PLAN.id}`);
  });
});

describe("modifier dans le tableau", () => {
  it("enregistre une cellule quand on la quitte, seulement si elle a changé, au montant exact", async () => {
    const m = await ouvrir(DEUX, "focal", { modifications: { "/activites/act-1": (c) => ({ corps: { ...ACTIVITES[0], ...c } }) } });
    await userEvent.click(cellule("Activité, activité 1"));
    await userEvent.tab();
    expect(ecrits(m)).toHaveLength(0);
    await reecrire("Budget prévu, activité 1", "1 250,5");
    await userEvent.tab();
    expect(await screen.findByText("Modifications enregistrées.")).toBeInTheDocument();
    await userEvent.selectOptions(cellule("Trimestre, activité 1"), "T2 à T3");
    await userEvent.selectOptions(cellule("Don, activité 1"), "DON-E");
    await waitFor(() => expect(ecrits(m)).toHaveLength(3));
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ budget: "1250.5" }, { trimestre_debut: 2, trimestre_fin: 3 }, { don_id: EUROS }]);
  });

  it("ne propose que les dons encore répartis sur le projet", async () => {
    await ouvrir(DEUX);
    await waitFor(() => expect(within(cellule("Don, activité 1")).getAllByRole("option").map((o) => o.textContent)).toEqual(["DON-1", "DON-E"]));
  });

  it("se parcourt au clavier : Entrée et flèches changent de cellule, et Entrée enregistre", async () => {
    const m = await ouvrir(DEUX, "focal", { modifications: { "/activites/act-1": (c) => ({ corps: { ...ACTIVITES[0], ...c } }) } });
    await userEvent.click(cellule("Activité, activité 1"));
    await userEvent.keyboard("{Control>}a{/Control}");
    (cellule("Activité, activité 1") as HTMLTextAreaElement).select();
    await userEvent.keyboard("Creuser{Enter}");
    expect(cellule("Activité, activité 2")).toHaveFocus();
    await waitFor(() => expect(ecrits(m).map((a) => a.corps)).toEqual([{ intitule: "Creuser" }]));
    await userEvent.keyboard("{ArrowRight}");
    expect(cellule("Responsable, activité 2")).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(cellule("Responsable, activité 1")).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(cellule("Activité, activité 1")).toHaveFocus();
    // au milieu d'un texte, la flèche reste dans le texte
    (cellule("Activité, activité 1") as HTMLTextAreaElement).setSelectionRange(2, 2);
    fireEvent.keyDown(cellule("Activité, activité 1"), { key: "ArrowRight" });
    expect(cellule("Activité, activité 1")).toHaveFocus();
    // Entrée en dernière ligne n'écrit pas de retour à la ligne
    cellule("Activité, activité 2").focus();
    await userEvent.keyboard("{Enter}");
    expect(cellule("Activité, activité 2")).toHaveValue("Former");
  });

  it("un refus se lit sous la cellule, garde la saisie et bloque la soumission ; Échap rend la valeur", async () => {
    const m = await ouvrir(DEUX, "focal", { modifications: { "/activites/act-1": () => ({ statut: 422, corps: { code: "SAISIE_INVALIDE", champ: "budget", message: "Pas de décimale pour cette devise." } }) } });
    await reecrire("Budget prévu, activité 1", "12,34");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("Pas de décimale pour cette devise.");
    expect(cellule("Budget prévu, activité 1")).toHaveValue("12,34");
    expect(cellule("Budget prévu, activité 1")).toHaveAttribute("aria-invalid", "true");
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(bouton("Soumettre"));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Soumettre" }));
    expect(await screen.findByText(/corrigez-la avant de soumettre/)).toBeInTheDocument();
    expect(ecrits(m).every((a) => a.methode === "PATCH")).toBe(true);
    cellule("Budget prévu, activité 1").focus();
    await userEvent.keyboard("{Escape}");
    expect(net((cellule("Budget prévu, activité 1") as HTMLInputElement).value)).toBe("1 000,00");
    expect(screen.queryByText("Pas de décimale pour cette devise.")).not.toBeInTheDocument();
  });

  it("un texte vidé ou un montant illisible ne part pas", async () => {
    const m = await ouvrir(DEUX);
    await userEvent.clear(cellule("Responsable, activité 1"));
    await reecrire("Budget prévu, activité 1", "12.5");
    await userEvent.tab();
    expect(await screen.findAllByRole("alert")).toHaveLength(2);
    expect(ecrits(m)).toHaveLength(0);
  });

  it("rattache une activité à une composante de son don et règle son importance", async () => {
    const m = await ouvrir(DEUX, "focal", { modifications: { "/activites/act-1": () => ({ corps: {} }) } });
    const composante = await screen.findByLabelText("Composante, activité 1");
    expect(within(composante).getAllByRole("option").map((o) => o.textContent)).toEqual(["1. Infrastructures", "2. Formation"]);
    expect(screen.queryByLabelText("Composante, activité 2")).not.toBeInTheDocument(); // son don n'est pas découpé
    await userEvent.selectOptions(composante, "2. Formation");
    await userEvent.selectOptions(cellule("Importance, activité 1"), "5");
    await waitFor(() => expect(ecrits(m).map((a) => a.corps)).toEqual([{ composante_id: "c-formation" }, { importance: 5 }]));
  });

  it("donne à une activité sa quantité prévue avec son unité, ou aucune", async () => {
    const m = await ouvrir(DEUX, "focal", { modifications: { "/activites/act-1": () => ({ corps: {} }) } });
    expect(cellule("Quantité prévue, activité 1")).toHaveValue("20 forages");
    await reecrire("Quantité prévue, activité 1", "vingt");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("Écrivez un nombre puis une unité");
    await reecrire("Quantité prévue, activité 1", "12,5 km de piste");
    await userEvent.tab();
    await waitFor(() => expect(ecrits(m)).toHaveLength(1));
    await userEvent.clear(cellule("Quantité prévue, activité 1"));
    await userEvent.tab();
    await waitFor(() => expect(ecrits(m).map((a) => a.corps)).toEqual([{ quantite: "12.5", unite: "km de piste" }, { quantite: null, unite: null }]));
  });

  it("ajoute des activités à la suite, le don et le responsable restent", async () => {
    const m = await ouvrir(DEUX, "focal", { creations: { [`/ptba/${BROUILLON.id}/activites`]: () => ({ statut: 201, corps: {} }) } });
    await userEvent.click(await screen.findByRole("button", { name: "Ajouter des activités" }));
    const champ = (nom: string) => within(screen.getByRole("form")).getByLabelText(nom);
    await userEvent.type(champ("Activité"), "Équiper");
    await userEvent.type(champ("Responsable"), "Chef");
    await userEvent.selectOptions(champ("Don"), "DON-1 (USD)");
    await userEvent.type(champ("Budget prévu"), "75");
    await userEvent.click(bouton("Enregistrer"));
    await waitFor(() => expect(champ("Activité")).toHaveValue(""));
    expect(champ("Responsable")).toHaveValue("Chef");
    expect(champ("Don")).toHaveValue(DON.id);
    expect(ecrits(m)[0]?.corps).toMatchObject({ intitule: "Équiper", don_id: DON.id, trimestre_debut: "1", trimestre_fin: "4", budget: "75" });
  });

  it("retire une activité après confirmation", async () => {
    const m = await ouvrir(DEUX, "focal", { suppressions: { "/activites/act-2": () => ({ statut: 204, corps: null }) } });
    await userEvent.click(bouton("Retirer : Former"));
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Retirer" }));
    expect(await screen.findByText("Activité retirée.")).toBeInTheDocument();
    expect(ecrits(m).map((a) => `${a.methode} ${a.url}`)).toEqual(["DELETE /api/activites/act-2"]);
  });

  it("sans don réparti, dit à qui s'adresser au lieu d'un formulaire inutile", async () => {
    await ouvrir([detail(BROUILLON, { activites: [], totaux: [], total_reference: null })], "focal", {
      listes: listesPtba([detail(BROUILLON, { activites: [], totaux: [], total_reference: null })], { [`/projets/${PROJET.id}/allocations`]: () => ({ corps: { lignes: [], total: 0 } }) }),
    });
    expect(await screen.findByText(/doit d'abord lui en répartir un/)).toBeInTheDocument();
    absent("Ajouter des activités");
    absent("Soumettre");
  });
});

describe("le circuit", () => {
  const GESTES = ["Ajouter des activités", "Soumettre", "Approuver", "Rejeter", "Réviser", "Préparer la version suivante"];
  it.each([
    ["brouillon", "focal", ["Ajouter des activités", "Soumettre"]],
    ["brouillon", "autre", []],
    ["brouillon", "gestion", []],
    ["brouillon", "decideur", []],
    ["soumis", "decideur", ["Approuver", "Rejeter"]],
    ["soumis", "focal", []],
    ["soumis", "gestion", []],
    ["approuve", "focal", ["Réviser"]],
    ["approuve", "decideur", []],
    ["rejete", "focal", ["Préparer la version suivante"]],
    ["rejete", "lecteur", []],
    ["remplace", "focal", []],
  ] as const)("%s, vu par %s", async (statut, qui, attendus) => {
    await ouvrir([detail({ ...PLAN, statut, motif: "Budget trop haut" })], qui);
    if (statut === "brouillon" && qui === "focal") await screen.findByRole("button", { name: "Ajouter des activités" });
    expect(GESTES.filter((name) => screen.queryByRole("button", { name }))).toEqual(attendus);
    if (statut === "rejete") expect(screen.getByText(/Motif : Budget trop haut/)).toBeInTheDocument();
  });

  it("un projet clos ne se planifie plus", async () => {
    const clos = { [`/projets/${PROJET.id}`]: () => ({ corps: { ...PROJET, statut: "clos" } }) };
    await ouvrir([detail(BROUILLON)], "focal", { listes: listesPtba([detail(BROUILLON)], clos) });
    absent("Soumettre");
    expect(screen.queryByLabelText("Budget prévu, activité 1")).not.toBeInTheDocument();
  });

  it("commence le plan de l'année", async () => {
    let cree = false;
    const vide = detail(BROUILLON, { version: 1, activites: [], totaux: [], total_reference: null });
    const m = await ouvrir([], "focal", {
      listes: listesPtba([vide], { "/ptba": () => ({ corps: { lignes: cree ? [vide] : [], total: 0 } }) }),
      creations: { "/ptba": () => { cree = true; return { statut: 201, corps: vide }; } },
    });
    await userEvent.click(await screen.findByRole("button", { name: `Préparer le PTBA ${AN}` }));
    expect(await screen.findByText("PTBA créé : ajoutez ses activités.")).toBeInTheDocument();
    expect(ecrits(m)[0]?.corps).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string, projet_id: PROJET.id, annee: AN });
  });

  it("soumet après confirmation ; un refus du serveur se lit", async () => {
    const m = await ouvrir(DEUX, "focal", { creations: { [`/ptba/${BROUILLON.id}/soumission`]: () => ({ statut: 422, corps: { code: "PTBA_DEPASSE_ALLOCATION", message: "Le PTBA dépasse le montant alloué au projet." } }) } });
    await userEvent.click(bouton("Soumettre"));
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Soumettre" }));
    expect(await screen.findByText("Le PTBA dépasse le montant alloué au projet.")).toBeInTheDocument();
  });

  it("le décideur approuve en sachant ce qu'il remplace, ou rejette avec un motif", async () => {
    const chemin = `/ptba/${BROUILLON.id}/decision`;
    const soumis = detail({ ...BROUILLON, statut: "soumis", soumis_le: "2026-02-01T09:00:00Z" });
    const m = await ouvrir([soumis, detail(PLAN)], "decideur", { creations: { [chemin]: () => ({ corps: {} }) } });
    await userEvent.click(bouton("Rejeter"));
    await userEvent.click(bouton("Enregistrer"));
    expect(ecrits(m)).toHaveLength(0); // le motif est obligatoire
    await userEvent.type(screen.getByLabelText("Motif du rejet"), "Trop cher");
    await userEvent.click(bouton("Enregistrer"));
    expect(await screen.findByText("PTBA rejeté.")).toBeInTheDocument();
    await userEvent.click(bouton("Approuver"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("remplace la version 1");
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approuver" }));
    expect(await screen.findByText("PTBA approuvé.")).toBeInTheDocument();
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ statut: "rejete", motif: "Trop cher" }, { statut: "approuve" }]);
  });

  it("réviser ouvre la version suivante", async () => {
    let revise = false;
    const m = await ouvrir([detail(PLAN)], "focal", {
      listes: listesPtba(DEUX, { "/ptba": () => ({ corps: { lignes: revise ? DEUX : [PLAN], total: 1 } }) }),
      creations: { [`/ptba/${PLAN.id}/revision`]: () => { revise = true; return { statut: 201, corps: BROUILLON }; } },
    });
    await userEvent.click(bouton("Réviser"));
    expect(await screen.findByLabelText("Budget prévu, activité 1")).toBeInTheDocument();
    const compteRendu = screen.getByText(/Nouvelle version créée/);
    await waitFor(() => expect(document.activeElement).toContainElement(compteRendu));
    expect(document.body).not.toHaveFocus();
    expect(m.routeur.state.location.search).toMatchObject({ version: 2 });
  });

  it.each([["focal", DEUX], ["decideur", [detail(PLAN)]]] as const)("sans violation d'accessibilité : %s", async (qui, versions) => {
    const m = await ouvrir([...versions], qui);
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

it("la fiche d'un projet mène à son plan", async () => {
  await monter(`/projets/${PROJET.id}`, { comptes: Object.values(COMPTES), connecteComme: "focal", listes: listesPtba([detail(PLAN)]) });
  await userEvent.click(await screen.findByRole("link", { name: "Voir le plan annuel" }));
  expect(await screen.findByRole("heading", { level: 1, name: `PTBA ${AN}` })).toBeInTheDocument();
});

describe("les avis avant l'approbation", () => {
  const SOUMIS = { ...PLAN, statut: "soumis" as const, decide_le: null };
  const COMITE = { don_id: null, don_code: null, avis: null, rendu_le: null, motif: "", document_id: null, document_nom: null };
  const BAILLEUR = { ...COMITE, don_id: DON.id, don_code: "DON-1" };
  const RENDU = { avis: "favorable" as const, rendu_le: "2026-01-12", document_id: "doc-1", document_nom: "pv.pdf" };
  const plan = (...avis: DetailPtba["avis"]) => [detail(SOUMIS, { avis })];

  it("le décideur n'approuve qu'une fois tous les avis favorables ; il peut rejeter avant", async () => {
    const m = await ouvrir(plan({ ...COMITE, ...RENDU }, BAILLEUR), "decideur");
    expect(screen.getAllByTestId("avis").map((x) => net(x.textContent))).toEqual([
      expect.stringMatching(/^Comité de pilotageFavorable12\/01\/2026pv\.pdf/),
      "Bailleur du don DON-1Attendu",
    ]);
    absent("Approuver");
    expect(bouton("Rejeter")).toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
    m.rendu.unmount();
    nettoyer();
    await ouvrir(plan({ ...COMITE, ...RENDU }, { ...BAILLEUR, ...RENDU }), "decideur");
    expect(bouton("Approuver")).toBeInTheDocument();
  });

  it("l'unité note l'adoption du comité, la centrale la réponse du bailleur, avec le document", async () => {
    const m = await ouvrir(plan(COMITE, BAILLEUR), "focal", { creations: { "/documents": () => ({ statut: 201, corps: {} }) } });
    absent("Noter l'avis : Bailleur du don DON-1");
    await userEvent.click(bouton("Noter l'avis : Comité de pilotage"));
    await userEvent.upload(screen.getByLabelText("Fichier"), new File(["%PDF-1.4 essai"], "pv.pdf", { type: "application/pdf" }));
    await userEvent.click(bouton("Joindre"));
    await screen.findByText("Avis enregistré : Comité de pilotage.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ ptba_id: PLAN.id, type: "ptba", avis: "favorable", rendu_le: expect.any(String), motif: "" });
    expect(ecrits(m)[0]?.corps).not.toHaveProperty("avis_don");
  });

  it("le bailleur ne se note que sur un plan adopté", async () => {
    const m = await ouvrir(plan(COMITE, BAILLEUR), "gestion");
    absent("Noter l'avis : Bailleur du don DON-1");
    m.rendu.unmount();
    nettoyer();
    await ouvrir(plan({ ...COMITE, ...RENDU }, BAILLEUR), "gestion");
    expect(bouton("Noter l'avis : Bailleur du don DON-1")).toBeInTheDocument();
  });
});
