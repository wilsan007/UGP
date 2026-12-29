import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { nettoyer } from "../../test/monter";
import { pageDe } from "../../test/referentiels";
import type { FauxServeur } from "../../test/serveur";
import { monterTemoin } from "../../test/Temoins";

afterEach(nettoyer);

const COMPTES = Array.from({ length: 120 }, (_, i) => ({
  code: `C${String(i + 1).padStart(3, "0")}`,
  label: { fr: `Compte ${i + 1}` },
  classe: 1,
  nature: "bilan",
  sens_normal: "debit",
  imputable: true,
  actif: true,
}));

/** Un serveur qui pagine pour de vrai (sans trier ni chercher : on vérifie ce qui lui est demandé). */
const paginer = (elements: unknown[]) => (r: URLSearchParams) => ({ corps: pageDe(elements, r) });
const listes = (elements: unknown[] = COMPTES): FauxServeur["listes"] => ({ "/comptes/": paginer(elements) });

async function ouvrir(chemin = "/comptes", l: FauxServeur["listes"] = listes()) {
  const m = await monterTemoin(chemin, { listes: l });
  await screen.findByRole("table");
  return m;
}
const demandes = (m: { serveur: FauxServeur }, ressource = "/comptes/") =>
  m.serveur.appels.filter((a) => a.url.includes(`${ressource}?`)).map((a) => a.url.split("?")[1]);
const derniere = (m: { serveur: FauxServeur }, ressource?: string) => demandes(m, ressource).at(-1);
const premier = () => within(screen.getAllByTestId("ligne")[0]!).getAllByRole("cell")[0]!.textContent;
const chercher = () => screen.getByRole("searchbox", { name: "Code ou libellé" });

describe("la grille : pages", () => {
  it("montre cinquante lignes, le total et la position", async () => {
    await ouvrir();
    expect(screen.getAllByTestId("ligne")).toHaveLength(50);
    expect(screen.getByText("Page 1 sur 3")).toBeInTheDocument();
    expect(screen.getByText("Éléments : 120")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Page précédente" })).toBeDisabled();
  });

  it("avance et recule, et retient la page dans l'adresse", async () => {
    const m = await ouvrir("/comptes?page=2");
    expect(premier()).toBe("C051");
    await userEvent.click(screen.getByRole("button", { name: "Page suivante" }));
    await waitFor(() => expect(premier()).toBe("C101"));
    expect(m.routeur.state.location.search).toMatchObject({ page: 3 });
    expect(screen.getByRole("button", { name: "Page suivante" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Page précédente" }));
    await waitFor(() => expect(premier()).toBe("C051"));
  });

  it("ramène à la dernière page quand l'adresse en demande une qui n'existe plus", async () => {
    const m = await ouvrir("/comptes?page=9");
    await waitFor(() => expect(premier()).toBe("C101"));
    expect(m.routeur.state.location.search).toMatchObject({ page: 3 });
  });

  it("une liste d'une seule page n'offre pas de changer de page", async () => {
    await ouvrir("/comptes", listes(COMPTES.slice(0, 50)));
    expect(screen.getByText("Éléments : 50")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Page suivante" })).not.toBeInTheDocument();
  });

  it("reprend l'état écrit dans l'adresse", async () => {
    const m = await ouvrir("/comptes?q=ban&tri=libelle");
    expect(derniere(m)).toBe("page=1&q=ban&tri=libelle");
    expect(chercher()).toHaveValue("ban");
    expect(screen.getByRole("combobox", { name: "Trier par" })).toHaveValue("libelle");
  });
});

describe("la grille : tri et recherche", () => {
  const entete = () => screen.getByRole("columnheader", { name: "Libellé" });

  it("trie sur une colonne, depuis la première page, puis revient à l'ordre habituel", async () => {
    const m = await ouvrir("/comptes?page=2");
    await userEvent.click(within(entete()).getByRole("button"));
    await waitFor(() => expect(derniere(m)).toBe("page=1&tri=libelle"));
    expect(entete()).toHaveAttribute("aria-sort", "ascending");
    await userEvent.click(within(entete()).getByRole("button"));
    await waitFor(() => expect(entete()).not.toHaveAttribute("aria-sort"));
    expect(m.routeur.state.location.search).not.toHaveProperty("tri", "libelle");
  });

  it("trie aussi depuis la liste déroulante, seul moyen sur un téléphone", async () => {
    const m = await ouvrir();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Trier par" }), "Libellé");
    await waitFor(() => expect(derniere(m)).toBe("page=1&tri=libelle"));
  });

  it("n'offre pas de trier sur une colonne que le serveur ne trie pas", async () => {
    await ouvrir();
    expect(within(screen.getByRole("columnheader", { name: "Nature" })).queryByRole("button")).not.toBeInTheDocument();
  });

  it("ne demande jamais un tri que la liste n'offre pas", async () => {
    const m = await ouvrir("/comptes?tri=nature");
    expect(demandes(m)).toEqual(["page=1"]);
  });

  it("cherche une fois la frappe posée, depuis la première page", async () => {
    const m = await ouvrir("/comptes?page=2");
    await userEvent.type(chercher(), "banque");
    await waitFor(() => expect(derniere(m)).toBe("page=1&q=banque"));
    // Une requête par saisie posée, pas une par touche.
    expect(demandes(m)).toEqual(["page=2", "page=1&q=banque"]);
    expect(chercher()).toHaveFocus();
  });

  it("une recherche sans résultat le dit et s'efface d'un clic", async () => {
    await monterTemoin("/comptes?q=zzz", { listes: { "/comptes/": (r) => paginer(r.get("q") ? [] : COMPTES)(r) } });
    expect(await screen.findByText("Aucun résultat pour « zzz ».")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Effacer la recherche" }));
    await screen.findByRole("table");
    expect(chercher()).toHaveValue("");
  });
});

describe("la grille : ses quatre états", () => {
  it("chargement, puis données", async () => {
    const m = await monterTemoin("/tiers", { listes: { "/tiers/": () => ({ corps: { total: 0, lignes: [] } }) } });
    let finir = () => {};
    m.serveur.retard = new Promise<void>((fin) => (finir = fin));
    m.serveur.listes["/comptes/"] = paginer(COMPTES);
    void m.routeur.navigate({ to: "/comptes" as never });
    expect(await screen.findByRole("status", { name: "Chargement en cours" })).toBeInTheDocument();
    finir();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Chargement en cours" })).not.toBeInTheDocument();
  });

  it("vide : une phrase et l'action suivante", async () => {
    await monterTemoin("/comptes", { listes: listes([]) });
    expect(await screen.findByText("Aucun élément : créez le premier.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Exporter/ })).not.toBeInTheDocument();
  });

  it("erreur : le motif exact du refus, et « Réessayer »", async () => {
    let refuse = true;
    await monterTemoin("/comptes", {
      listes: { "/comptes/": (r) => (refuse ? { statut: 422, corps: { code: "X", message: "Page invalide." } } : paginer(COMPTES)(r)) },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Page invalide.");
    refuse = false;
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("n'a aucune violation d'accessibilité", async () => {
    const m = await ouvrir("/comptes?tri=libelle");
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

describe("la grille : cartes, montants et changement de liste", () => {
  const operation = (n: number, projet: string) => ({
    id: `${projet}-${n}`,
    date: "2026-02-15",
    libelle: `Pièce ${n} de ${projet}`,
    montant: "12345678901234567890.00",
  });
  const operations: FauxServeur["listes"] = {
    "/projets/p1/operations/": paginer(Array.from({ length: 60 }, (_, i) => operation(i + 1, "p1"))),
    "/projets/p2/operations/": paginer([operation(4, "p2")]),
  };

  it("chaque cellule porte le nom de sa colonne, montré sur un téléphone", async () => {
    await ouvrir("/operations", operations);
    expect(screen.getByRole("table")).toHaveClass("stacked");
    const cellules = within(screen.getAllByTestId("ligne")[0]!).getAllByRole("cell");
    expect(cellules.map((c) => c.getAttribute("data-label"))).toEqual(["Date", "Libellé", "Montant"]);
  });

  it("un montant exact, qu'aucun nombre JavaScript ne saurait porter", async () => {
    await ouvrir("/operations", operations);
    const ligne = screen.getByText("Pièce 1 de p1").closest("tr")!;
    expect(ligne.textContent?.replace(/\s/g, "")).toContain("12345678901234567890DJF");
  });

  it("changer de projet repart de zéro, sans montrer les lignes de l'ancien", async () => {
    const m = await ouvrir("/operations?page=2&q=Pi%C3%A8ce", operations);
    await screen.findByText("Pièce 51 de p1");
    let finir = () => {};
    m.serveur.retard = new Promise<void>((fin) => (finir = fin));
    await userEvent.click(screen.getByRole("button", { name: "Projet P2" }));
    await waitFor(() => expect(screen.queryByText("Pièce 51 de p1")).not.toBeInTheDocument());
    finir();
    expect(await screen.findByText("Pièce 4 de p2")).toBeInTheDocument();
    expect(derniere(m, "/operations/")).toBe("page=1");
  });
});

const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");

describe("la grille : colonnes au choix", () => {
  it("masque une colonne décochée, s'en souvient, et « Tout afficher » la remet", async () => {
    const m = await ouvrir("/comptes-groupes");
    expect(screen.getByRole("columnheader", { name: "Nature" })).toBeInTheDocument();
    await userEvent.click(screen.getByText("Colonnes", { selector: "summary" }));
    const nature = screen.getByRole("checkbox", { name: "Nature" });
    expect(nature).toBeChecked();
    await userEvent.click(nature);
    await waitFor(() => expect(screen.queryByRole("columnheader", { name: "Nature" })).not.toBeInTheDocument());
    expect(JSON.parse(window.localStorage.getItem("ugp.colonnes./comptes/") ?? "[]")).toEqual(["nature"]);
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Tout afficher" }));
    await waitFor(() => expect(screen.getByRole("columnheader", { name: "Nature" })).toBeInTheDocument());
    expect(window.localStorage.getItem("ugp.colonnes./comptes/")).toBeNull();
  });

  it("ne laisse pas masquer la dernière colonne visible", async () => {
    await ouvrir("/comptes-groupes");
    await userEvent.click(screen.getByText("Colonnes", { selector: "summary" }));
    for (const nom of ["Classe", "Nature", "Sens normal", "Imputable", "Actif", "Libellé"]) {
      await userEvent.click(screen.getByRole("checkbox", { name: nom }));
    }
    const code = screen.getByRole("checkbox", { name: "Code" });
    expect(code).toBeChecked();
    expect(code).toBeDisabled();
  });
});

describe("la grille : regrouper", () => {
  const elements = [
    { ...COMPTES[0]!, code: "C1", nature: "bilan", classe: 1 },
    { ...COMPTES[1]!, code: "C2", nature: "gestion", classe: 2 },
    { ...COMPTES[2]!, code: "C3", nature: "bilan", classe: 1 },
  ];

  it("range les lignes par groupe, chaque groupe dépliable avec son compte, et le choix reste dans l'adresse", async () => {
    const m = await ouvrir("/comptes-groupes", listes(elements));
    expect(screen.getAllByTestId("ligne")).toHaveLength(3);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Regrouper par" }), "Nature");
    await waitFor(() => expect(m.rendu.container.querySelectorAll(".liste__groupe")).toHaveLength(2));
    const groupes = [...m.rendu.container.querySelectorAll<HTMLDetailsElement>(".liste__groupe")];
    expect(groupes.map((g) => net(g.querySelector("summary")!.textContent))).toEqual(["Bilan 2 lignes", "Gestion 1 ligne"]);
    expect(groupes.every((g) => g.open)).toBe(true);
    expect(within(groupes[0]!).getAllByTestId("ligne")).toHaveLength(2);
    expect(m.routeur.state.location.search).toMatchObject({ groupe: "nature" });
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Regrouper par" }), "");
    await waitFor(() => expect(screen.getAllByTestId("ligne")).toHaveLength(3));
    expect(m.rendu.container.querySelectorAll(".liste__groupe")).toHaveLength(0);
  });
});
