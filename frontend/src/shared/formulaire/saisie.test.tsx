import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { nettoyer } from "../../test/monter";
import type { FauxServeur } from "../../test/serveur";
import { monterTemoin } from "../../test/Temoins";

afterEach(nettoyer);

const page = (elements: unknown[]) => ({ corps: { total: elements.length, lignes: elements } });

const PLAN = [
  { code: "60", label: { fr: "Achats", en: "Purchases" } },
  { code: "6011", label: { fr: "Fournitures", en: "Supplies" } },
];

const listes: FauxServeur["listes"] = {
  "/tiers/": () => page([]),
  "/comptes/": (r) => {
    const q = (r.get("q") ?? "").toLowerCase();
    return page(PLAN.filter((c) => c.code.startsWith(q) || c.label.fr.toLowerCase().includes(q)));
  },
};

const cree: FauxServeur["creations"] = {
  "/tiers/": (corps) => ({ statut: 201, corps }),
  "/comptes/": (corps) => ({ statut: 201, corps }),
};

async function ouvrir(chemin: string, creations = cree) {
  const m = await monterTemoin(chemin, { listes, creations });
  await screen.findByRole("searchbox");
  return m;
}

const envois = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode === "POST").map((a) => a.corps);
const formulaire = () => screen.getByRole("form");
const champ = (nom: string | RegExp) => within(formulaire()).getByLabelText(nom);
const ouvrirTiers = async (creations = cree) => {
  const m = await ouvrir("/tiers", creations);
  await userEvent.click(screen.getByRole("button", { name: "Nouveau tiers" }));
  return m;
};
const ouvrirComptes = async (creations = cree) => {
  const m = await ouvrir("/comptes", creations);
  await userEvent.click(screen.getByRole("button", { name: "Nouveau compte" }));
  return m;
};

describe("le formulaire de saisie", () => {
  it("s'ouvre le curseur dans le premier champ et suit l'ordre de lecture à la tabulation", async () => {
    await ouvrirTiers();
    expect(champ("Code")).toHaveFocus();
    await userEvent.tab();
    expect(champ("Nom")).toHaveFocus();
    await userEvent.tab();
    expect(champ("Nature")).toHaveFocus();
    await userEvent.tab();
    expect(within(formulaire()).getByRole("button", { name: "Enregistrer" })).toHaveFocus();
  });

  it("enchaîne dix tiers sans souris, en proposant le code suivant", async () => {
    const m = await ouvrir("/tiers");
    screen.getByRole("button", { name: "Nouveau tiers" }).focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("F-001");
    for (let rang = 1; rang <= 10; rang++) {
      await userEvent.tab(); // nom
      await userEvent.keyboard(`Maison ${rang}`);
      if (rang === 1) {
        await userEvent.tab(); // nature, retenue ensuite
        await userEvent.selectOptions(champ("Nature"), "fournisseur");
      }
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(within(formulaire()).getByRole("status")).toHaveTextContent(`Saisis dans cette série : ${rang}`));
      const attendu = `F-${String(rang + 1).padStart(3, "0")}`;
      expect(champ("Code")).toHaveValue(attendu);
      expect(champ("Code")).toHaveFocus();
      expect(champ("Nom")).toHaveValue("");
      expect(champ("Nature")).toHaveValue("fournisseur");
    }
    expect(envois(m)).toHaveLength(10);
    expect(envois(m)[9]).toEqual({ code: "F-010", nom: "Maison 10", nature: "fournisseur" });
  });

  it("remplace le code proposé dès qu'on tape par-dessus", async () => {
    await ouvrirTiers();
    await userEvent.keyboard("F-001");
    await userEvent.type(champ("Nom"), "A");
    await userEvent.selectOptions(champ("Nature"), "autre");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(champ("Code")).toHaveValue("F-002"));
    await userEvent.keyboard("ZZ"); // le code proposé est sélectionné
    expect(champ("Code")).toHaveValue("ZZ");
  });

  it("signale chaque champ obligatoire vide, sans rien envoyer, et va au premier", async () => {
    const m = await ouvrirTiers();
    await userEvent.type(champ("Nom"), "   {Enter}");
    for (const nom of ["Code", "Nom", "Nature"]) {
      expect(champ(nom)).toHaveAttribute("aria-invalid", "true");
      expect(champ(nom)).toHaveAccessibleDescription(/obligatoire/);
    }
    expect(champ("Code")).toHaveFocus();
    expect(envois(m)).toHaveLength(0);
    await userEvent.keyboard("F");
    expect(champ("Code")).not.toHaveAttribute("aria-invalid");
  });

  it("montre le refus du serveur sur le champ qu'il vise, garde la saisie et y mène le curseur", async () => {
    await ouvrirTiers({
      "/tiers/": () => ({ statut: 422, corps: { code: "REGLE_INVALIDE", message: "Le code F-1 existe déjà", champ: "code" } }),
    });
    await userEvent.keyboard("F-1");
    await userEvent.type(champ("Nom"), "Maison");
    await userEvent.selectOptions(champ("Nature"), "autre");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(champ("Code")).toHaveAccessibleDescription("Le code F-1 existe déjà"));
    expect(champ("Code")).toHaveFocus();
    expect(champ("Nom")).toHaveValue("Maison");
    expect(within(formulaire()).getAllByRole("alert")).toHaveLength(1);
  });

  it("montre au niveau du formulaire un refus qui ne vise aucun champ connu", async () => {
    await ouvrirTiers({
      "/tiers/": () => ({ statut: 422, corps: { code: "REGLE_INVALIDE", message: "Période close", champ: "ailleurs" } }),
    });
    await userEvent.keyboard("F-1");
    await userEvent.type(champ("Nom"), "Maison");
    await userEvent.selectOptions(champ("Nature"), "autre");
    await userEvent.keyboard("{Enter}");
    expect(await within(formulaire()).findByRole("alert")).toHaveTextContent("Période close");
  });

  it("n'envoie qu'une fois quand on valide deux fois", async () => {
    const m = await ouvrirTiers();
    await userEvent.keyboard("F-1");
    await userEvent.type(champ("Nom"), "Maison");
    await userEvent.selectOptions(champ("Nature"), "autre");
    let finir = () => {};
    m.serveur.retard = new Promise<void>((fin) => (finir = fin));
    await userEvent.type(champ("Nom"), "{Enter}{Enter}");
    finir();
    await waitFor(() => expect(champ("Nom")).toHaveValue(""));
    expect(envois(m)).toHaveLength(1);
  });

  it("valide avec Entrée depuis une liste de choix", async () => {
    const m = await ouvrirTiers();
    await userEvent.keyboard("F-1");
    await userEvent.type(champ("Nom"), "Maison");
    await userEvent.selectOptions(champ("Nature"), "autre");
    champ("Nature").focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(envois(m)).toHaveLength(1));
  });

  it("recharge la liste après un enregistrement", async () => {
    const m = await ouvrirTiers();
    const lectures = () => m.serveur.appels.filter((a) => a.methode === "GET" && a.url.includes("/tiers/")).length;
    const avant = lectures();
    await userEvent.keyboard("F-1");
    await userEvent.type(champ("Nom"), "Maison");
    await userEvent.selectOptions(champ("Nature"), "autre");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(lectures()).toBeGreaterThan(avant));
  });

  it("se ferme avec Échap ou « Fermer » et rend le curseur au bouton", async () => {
    await ouvrirTiers();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nouveau tiers" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(within(formulaire()).getByRole("button", { name: "Fermer" }));
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("n'a aucune violation d'accessibilité, erreurs comprises", async () => {
    const m = await ouvrirComptes();
    await userEvent.type(champ("Code"), "{Enter}");
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

describe("la recherche d'imputation", () => {
  const parent = () => within(formulaire()).getByRole("combobox", { name: "Compte parent" });
  const options = () => within(formulaire()).queryAllByRole("option", { name: / — / }).map((o) => o.textContent);

  it("cherche par libellé, choisit au clavier et envoie le code", async () => {
    const m = await ouvrirComptes();
    await userEvent.keyboard("60111");
    await userEvent.type(champ("Libellé"), "Papier");
    await userEvent.selectOptions(champ("Sens normal"), "debit");
    await userEvent.type(parent(), "four");
    await waitFor(() => expect(options()).toEqual(["6011 — Fournitures"]));
    expect(parent()).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Enter}");
    expect(parent()).toHaveValue("6011 — Fournitures");
    expect(parent()).toHaveAttribute("aria-expanded", "false");
    expect(envois(m)).toHaveLength(0); // le premier Entrée choisit, il n'enregistre pas
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(envois(m)).toEqual([{ code: "60111", label: { fr: "Papier" }, sens_normal: "debit", parent: "6011", lettrable: false }]));
    // Retenus pour le suivant.
    await waitFor(() => expect(champ("Code")).toHaveValue("60112"));
    expect(parent()).toHaveValue("6011 — Fournitures");
  });

  it("parcourt les propositions aux flèches", async () => {
    await ouvrirComptes();
    await userEvent.type(parent(), "60");
    await waitFor(() => expect(options()).toHaveLength(2));
    await userEvent.keyboard("{ArrowDown}");
    const active = () => document.getElementById(parent().getAttribute("aria-activedescendant")!)!;
    expect(active()).toHaveTextContent("6011");
    await userEvent.keyboard("{ArrowDown}");
    expect(active()).toHaveTextContent("60 — Achats");
    await userEvent.keyboard("{ArrowUp}{Enter}");
    expect(parent()).toHaveValue("6011 — Fournitures");
  });

  it("ouvre la liste sans rien taper, avec Alt et flèche vers le bas", async () => {
    await ouvrirComptes();
    parent().focus();
    expect(parent()).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(options()).toHaveLength(2));
  });

  it("choisit la proposition attendue quand Entrée devance les résultats", async () => {
    await ouvrirComptes();
    await userEvent.type(parent(), "6011{Enter}");
    await waitFor(() => expect(parent()).toHaveValue("6011 — Fournitures"));
  });

  it("retient le code exact quand on tabule sans choisir", async () => {
    await ouvrirComptes();
    await userEvent.type(parent(), "60");
    await waitFor(() => expect(options()).toHaveLength(2));
    await userEvent.tab();
    expect(parent()).toHaveValue("60 — Achats");
  });

  it("n'invente aucun choix : un texte sans compte est signalé, rien n'est envoyé", async () => {
    const m = await ouvrirComptes();
    await userEvent.keyboard("6099");
    await userEvent.type(champ("Libellé"), "X");
    await userEvent.selectOptions(champ("Sens normal"), "debit");
    await userEvent.type(parent(), "zzz");
    expect(await within(formulaire()).findByText("Aucun résultat.")).toBeInTheDocument();
    await userEvent.tab();
    await userEvent.click(within(formulaire()).getByRole("button", { name: "Enregistrer" }));
    expect(parent()).toHaveAccessibleDescription(/Choisissez une proposition de la liste/);
    expect(envois(m)).toHaveLength(0);
  });

  it("Échap ferme la liste avant de fermer le formulaire", async () => {
    await ouvrirComptes();
    await userEvent.type(parent(), "60");
    await waitFor(() => expect(options()).toHaveLength(2));
    await userEvent.keyboard("{Escape}");
    expect(parent()).toHaveAttribute("aria-expanded", "false");
    expect(formulaire()).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("choisit aussi à la souris", async () => {
    await ouvrirComptes();
    await userEvent.type(parent(), "ach");
    await userEvent.click(await within(formulaire()).findByRole("option", { name: "60 — Achats" }));
    expect(parent()).toHaveValue("60 — Achats");
  });
});
