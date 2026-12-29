import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { nettoyer } from "../../test/monter";
import { monterTemoin } from "../../test/Temoins";
import { lireLargeurs } from "./largeurs";

afterEach(() => {
  nettoyer();
  document.documentElement.dir = "ltr";
});

const TIERS = { code: "F-1", nature: "fournisseur", nom: "Maison A", actif: true };
const CLE = "ugp.largeurs./tiers/";

async function ouvrir() {
  const m = await monterTemoin("/tiers", {
    listes: { "/tiers/": () => ({ corps: { total: 1, lignes: [TIERS] } }) },
  });
  await screen.findByText("Maison A");
  return m;
}

const poignee = (colonne = "Nom") => screen.getByRole("separator", { name: `Largeur de la colonne ${colonne}` });
const boite = () => screen.getByText("Maison A").closest<HTMLElement>(".liste__boite");

describe("la grille : largeur des colonnes", () => {
  it("offre une poignée par colonne, sans rien imposer tant qu'on n'y touche pas", async () => {
    await ouvrir();
    expect(screen.getAllByRole("separator", { name: /Largeur de la colonne/ })).toHaveLength(4);
    expect(poignee()).toHaveAttribute("aria-orientation", "vertical");
    expect(poignee()).toHaveAttribute("tabindex", "0");
    expect(boite()).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Nom" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rétablir les largeurs" })).not.toBeInTheDocument();
  });

  it("se règle au clavier, et la largeur est mémorisée", async () => {
    await ouvrir();
    poignee().focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(poignee()).toHaveAttribute("aria-valuenow", "192");
    expect(boite()).toHaveStyle({ inlineSize: "192px" });
    await userEvent.keyboard("{ArrowLeft}");
    expect(poignee()).toHaveAttribute("aria-valuenow", "176");
    expect(JSON.parse(window.localStorage.getItem(CLE) ?? "{}")).toEqual({ nom: 176 });
  });

  it("retrouve la largeur à la visite suivante, et « Entrée » la rend automatique", async () => {
    window.localStorage.setItem(CLE, JSON.stringify({ nom: 240 }));
    await ouvrir();
    expect(boite()).toHaveStyle({ inlineSize: "240px" });
    poignee().focus();
    await userEvent.keyboard("{Enter}");
    expect(boite()).toBeNull();
    expect(window.localStorage.getItem(CLE)).toBeNull();
  });

  it("rétablit toutes les largeurs d'un coup", async () => {
    window.localStorage.setItem(CLE, JSON.stringify({ nom: 240, code: 100 }));
    await ouvrir();
    await userEvent.click(screen.getByRole("button", { name: "Rétablir les largeurs" }));
    expect(boite()).toBeNull();
    expect(window.localStorage.getItem(CLE)).toBeNull();
  });

  it("se règle en glissant le séparateur, dans les bornes", async () => {
    await ouvrir();
    fireEvent.pointerDown(poignee(), { clientX: 300, button: 0 });
    fireEvent.pointerMove(window, { clientX: 340 });
    expect(poignee()).toHaveAttribute("aria-valuenow", "200");
    fireEvent.pointerMove(window, { clientX: -900 });
    expect(poignee()).toHaveAttribute("aria-valuenow", "64");
    fireEvent.pointerUp(window);
    fireEvent.pointerMove(window, { clientX: 900 });
    expect(poignee()).toHaveAttribute("aria-valuenow", "64");
    expect(JSON.parse(window.localStorage.getItem(CLE) ?? "{}")).toEqual({ nom: 64 });
  });

  it("en écriture droite-à-gauche, le sens du geste s'inverse", async () => {
    await ouvrir();
    document.documentElement.dir = "rtl";
    poignee().focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(poignee()).toHaveAttribute("aria-valuenow", "176");
    fireEvent.pointerDown(poignee(), { clientX: 300, button: 0 });
    fireEvent.pointerMove(window, { clientX: 260 });
    fireEvent.pointerUp(window);
    expect(poignee()).toHaveAttribute("aria-valuenow", "216");
  });

  it("ignore une mémoire abîmée ou hors bornes", () => {
    window.localStorage.setItem(CLE, "pas du JSON");
    expect(lireLargeurs("/tiers/")).toEqual({});
    window.localStorage.setItem(CLE, JSON.stringify({ nom: "200", code: 5, actif: 120, nature: 1e9 }));
    expect(lireLargeurs("/tiers/")).toEqual({ actif: 120 });
  });

  it("fonctionne quand le navigateur refuse la mémoire", async () => {
    const refus = () => {
      throw new Error("refusé");
    };
    const lire = vi.spyOn(Storage.prototype, "getItem").mockImplementation(refus);
    const ecrire = vi.spyOn(Storage.prototype, "setItem").mockImplementation(refus);
    await ouvrir();
    poignee().focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(boite()).toHaveStyle({ inlineSize: "176px" });
    lire.mockRestore();
    ecrire.mockRestore();
  });

  it("n'a aucune violation d'accessibilité", async () => {
    window.localStorage.setItem(CLE, JSON.stringify({ nom: 240 }));
    const m = await ouvrir();
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});
