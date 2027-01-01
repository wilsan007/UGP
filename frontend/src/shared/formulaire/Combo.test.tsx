import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";

import { violations } from "../../test/accessibilite";
import { horsEcran } from "../../test/horsEcran";
import { nettoyer } from "../../test/monter";
import { monterComposant } from "../../test/monterComposant";
import type { Reponses } from "../../test/monterComposant";
import { pageDe } from "../../test/referentiels";
import { Combo } from "./Combo";
import type { SaisieCombo, SourceCombo } from "./Combo";

afterEach(() => {
  nettoyer();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

const SOURCE: SourceCombo = { chemin: "/comptes/", option: (e: { code: string; nom: string }) => ({ code: e.code, libelle: e.nom }) };

const compte = (code: string, nom: string) => ({ code, nom });
const PETIT_PLAN = [compte("401", "Fournisseurs"), compte("411", "Clients"), compte("601", "Achats"), compte("607", "Marchandises")];
const GRAND_PLAN = Array.from({ length: 130 }, (_, i) => compte(String(1000 + i), `Compte ${i}`));

/** Le plan, filtré comme le serveur : début du code ou morceau du libellé. */
const plan = (comptes: ReturnType<typeof compte>[]) => ({
  listes: {
    "/comptes/": (recherche: URLSearchParams) => {
      const cherche = (recherche.get("q") ?? "").toLowerCase();
      const trouves = comptes.filter((c) => !cherche || c.code.startsWith(cherche) || c.nom.toLowerCase().includes(cherche));
      return { corps: pageDe(trouves, recherche) };
    },
  },
});

function Essai({ parcourir, placeholder, lectureSeule }: { parcourir?: boolean; placeholder?: string; lectureSeule?: boolean }) {
  const [valeur, definir] = useState<SaisieCombo>({ texte: "", choix: null });
  return (
    <Combo
      etiquette="Compte"
      source={SOURCE}
      valeur={valeur}
      onChange={definir}
      {...(parcourir ? { parcourir } : {})}
      {...(placeholder ? { placeholder } : {})}
      {...(lectureSeule ? { lectureSeule } : {})}
    />
  );
}

const champ = () => screen.getByRole("combobox", { name: "Compte" });
/** Le composant seul, une fois le routeur de l'essai chargé : le champ est là. */
async function ouvrir(noeud: ReactNode, reponses: Reponses) {
  const m = await monterComposant(noeud, reponses);
  await screen.findByRole("combobox", { name: "Compte" });
  return m;
}
const liste = () => screen.findByRole("listbox", { name: "Compte" });
const demandes = (m: Awaited<ReturnType<typeof monterComposant>>) =>
  m.serveur.appels.map((a) => a.url).filter((u) => u.includes("/comptes/"));

describe("la recherche d'imputation, comme avant", () => {
  it("n'ouvre rien d'un clic : il faut écrire, et elle ne propose alors que dix résultats", async () => {
    const m = await ouvrir(<Essai />, plan(GRAND_PLAN));
    await userEvent.click(champ());
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(demandes(m)).toEqual([]);
    await userEvent.type(champ(), "10");
    expect(await within(await liste()).findAllByRole("option")).toHaveLength(10);
    expect(demandes(m)).toContain("/api/comptes/?q=10");
    expect(screen.queryByText(/résultats affichés/)).not.toBeInTheDocument();
  });

  it("s'ouvre toujours à Alt + flèche vers le bas, sans rien taper", async () => {
    await ouvrir(<Essai />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    await userEvent.keyboard("{ArrowDown}");
    expect(await within(await liste()).findAllByRole("option")).toHaveLength(4);
  });
});

describe("la liste que l'on parcourt avant d'écrire", () => {
  it("s'ouvre d'un clic sur le champ vide et montre le plan", async () => {
    const m = await ouvrir(<Essai parcourir />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    const options = await within(await liste()).findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "401 — Fournisseurs",
      "411 — Clients",
      "601 — Achats",
      "607 — Marchandises",
    ]);
    expect(demandes(m)).toEqual(["/api/comptes/"]);
    expect(screen.queryByText(/résultats affichés/)).not.toBeInTheDocument();
  });

  it("coupe à quinze propositions, montre le reste sur demande, et dit qu'il y en a davantage", async () => {
    await ouvrir(<Essai parcourir />, plan(GRAND_PLAN));
    await userEvent.click(champ());
    expect(await within(await liste()).findAllByRole("option")).toHaveLength(15);
    await userEvent.click(screen.getByRole("button", { name: "Afficher les 35 autres" }));
    expect(within(await liste()).getAllByRole("option")).toHaveLength(50);
    expect(screen.getByRole("status")).toHaveTextContent("50 résultats affichés sur 130 : tapez pour affiner.");
  });

  it("se restreint en tapant", async () => {
    const m = await ouvrir(<Essai parcourir />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    await liste();
    await userEvent.type(champ(), "60");
    await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Compte" })).getAllByRole("option")).toHaveLength(2));
    expect(demandes(m)).toContain("/api/comptes/?q=60");
  });

  it("se choisit d'un clic sur la proposition, puis se rouvre pour en changer", async () => {
    await ouvrir(<Essai parcourir />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    await userEvent.click(within(await liste()).getByRole("option", { name: /^411/ }));
    expect(champ()).toHaveValue("411 — Clients");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await userEvent.click(champ());
    expect(await within(await liste()).findAllByRole("option")).toHaveLength(4);
    await userEvent.click(within(screen.getByRole("listbox", { name: "Compte" })).getByRole("option", { name: /^601/ }));
    expect(champ()).toHaveValue("601 — Achats");
  });

  it("se parcourt au clavier, la proposition active restant visible, et Entrée choisit", async () => {
    const defiler = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", { value: defiler, configurable: true, writable: true });
    await ouvrir(<Essai parcourir />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    await liste();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(defiler).toHaveBeenCalledTimes(2);
    expect(defiler).toHaveBeenCalledWith({ block: "nearest" });
    expect(champ()).toHaveAttribute("aria-activedescendant", expect.stringMatching(/-2$/));
    await userEvent.keyboard("{Enter}");
    expect(champ()).toHaveValue("601 — Achats");
  });

  it("Échap referme la liste sans rien choisir", async () => {
    await ouvrir(<Essai parcourir />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    await liste();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(champ()).toHaveValue("");
  });

  it("dit ce que veut dire un champ laissé vide", async () => {
    await ouvrir(<Essai parcourir placeholder="Premier compte" />, plan(PETIT_PLAN));
    expect(champ()).toHaveAttribute("placeholder", "Premier compte");
  });

  it("ne s'ouvre pas quand le champ est en lecture seule", async () => {
    const m = await ouvrir(<Essai parcourir lectureSeule />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(demandes(m)).toEqual([]);
  });

  it("n'a aucune violation d'accessibilité, liste ouverte", async () => {
    const m = await ouvrir(<Essai parcourir placeholder="Premier compte" />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    await liste();
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});


/** Un plan à trois niveaux : classe 4, compte 40, sous-comptes 401 et 402 ; classe 6. */
const ARBRE: SourceCombo = {
  chemin: "/comptes/",
  option: (e: { code: string; nom: string }) => ({ code: e.code, libelle: e.nom }),
  arbre: {
    chemin: "/comptes/",
    parent: (e: { parent?: string | null }) => e.parent ?? null,
    selectionnable: (e: { imputable?: boolean }) => e.imputable !== false,
  },
};
const noeud = (code: string, nom: string, parent: string | null, imputable = true) => ({ code, nom, parent, imputable });
const PLAN_EN_ARBRE = [
  noeud("4", "Tiers", null, false),
  noeud("40", "Fournisseurs", "4", false),
  noeud("401", "Fournisseurs locaux", "40"),
  noeud("402", "Fournisseurs étrangers", "40"),
  noeud("6", "Charges", null, false),
  noeud("601", "Achats", "6"),
];

function EssaiArbre() {
  const [valeur, definir] = useState<SaisieCombo>({ texte: "", choix: null });
  return <Combo etiquette="Compte" source={ARBRE} valeur={valeur} onChange={definir} parcourir />;
}
const lignes = (l: HTMLElement) => within(l).getAllByRole("treeitem").map((o) => o.textContent?.replace(/^[▸▾]/, ""));

describe("la liste qui se déplie", () => {
  it("n'affiche d'abord que les classes, puis chaque niveau quand on le déplie", async () => {
    await ouvrir(<EssaiArbre />, plan(PLAN_EN_ARBRE));
    await userEvent.click(champ());
    const l = await screen.findByRole("tree", { name: "Compte" });
    await waitFor(() => expect(lignes(l)).toEqual(["4 — Tiers", "6 — Charges"]));
    await userEvent.click(within(l).getByRole("button", { name: "Déplier 4" }));
    expect(lignes(l)).toEqual(["4 — Tiers", "40 — Fournisseurs", "6 — Charges"]);
    await userEvent.click(within(l).getByRole("button", { name: "Déplier 40" }));
    expect(lignes(l)).toEqual(["4 — Tiers", "40 — Fournisseurs", "401 — Fournisseurs locaux", "402 — Fournisseurs étrangers", "6 — Charges"]);
    await userEvent.click(within(l).getByRole("button", { name: "Replier 4" }));
    expect(lignes(l)).toEqual(["4 — Tiers", "6 — Charges"]);
  });

  it("un total se déplie d'un clic sur sa ligne sans se choisir ; une feuille se choisit", async () => {
    await ouvrir(<EssaiArbre />, plan(PLAN_EN_ARBRE));
    await userEvent.click(champ());
    const l = await screen.findByRole("tree", { name: "Compte" });
    await waitFor(() => expect(lignes(l)).toHaveLength(2));
    await userEvent.click(within(l).getByRole("treeitem", { name: /6 — Charges/ }));
    expect(champ()).toHaveValue("");
    await userEvent.click(within(l).getByRole("treeitem", { name: /601 — Achats/ }));
    expect(champ()).toHaveValue("601 — Achats");
  });

  it("se parcourt au clavier : flèche droite déplie, flèche gauche replie, Entrée choisit", async () => {
    await ouvrir(<EssaiArbre />, plan(PLAN_EN_ARBRE));
    await userEvent.click(champ());
    const l = await screen.findByRole("tree", { name: "Compte" });
    await waitFor(() => expect(lignes(l)).toHaveLength(2));
    await userEvent.keyboard("{ArrowRight}");
    expect(lignes(l)).toEqual(["4 — Tiers", "40 — Fournisseurs", "6 — Charges"]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(lignes(l)).toEqual(["4 — Tiers", "6 — Charges"]);
    await userEvent.keyboard("{ArrowDown}{ArrowRight}{ArrowDown}{Enter}");
    expect(champ()).toHaveValue("601 — Achats");
  });

  it("une liste de plus de quinze frères se coupe à quinze, le reste sur un bouton", async () => {
    const frere = Array.from({ length: 20 }, (_, i) => noeud(`6${String(i).padStart(2, "0")}`, `Compte ${i}`, "6"));
    await ouvrir(<EssaiArbre />, plan([noeud("6", "Charges", null, false), ...frere]));
    await userEvent.click(champ());
    const l = await screen.findByRole("tree", { name: "Compte" });
    await userEvent.click(await within(l).findByRole("button", { name: "Déplier 6" }));
    expect(within(l).getAllByRole("treeitem")).toHaveLength(1 + 15);
    await userEvent.click(within(l).getByRole("button", { name: "Afficher les 5 autres" }));
    expect(within(l).getAllByRole("treeitem")).toHaveLength(1 + 20);
  });

  it("dès qu'on tape, retombe sur la recherche à plat", async () => {
    await ouvrir(<EssaiArbre />, plan(PLAN_EN_ARBRE));
    await userEvent.click(champ());
    await screen.findByRole("tree", { name: "Compte" });
    await userEvent.type(champ(), "60");
    const l = await screen.findByRole("listbox", { name: "Compte" });
    await waitFor(() => expect(within(l).getAllByRole("option").map((o) => o.textContent)).toEqual(["601 — Achats"]));
  });

  it("est accessible, ouvert", async () => {
    const m = await ouvrir(<EssaiArbre />, plan(PLAN_EN_ARBRE));
    await userEvent.click(champ());
    await screen.findByRole("tree", { name: "Compte" });
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

describe("la liste ne se cache jamais à moitié", () => {
  it("s'ouvre vers le haut quand il n'y a plus de place dessous", async () => {
    horsEcran({ top: 700, bottom: 740 }); // au ras de la barre du bas (768 px)
    await ouvrir(<Essai parcourir />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    expect((await liste()).className).toContain("combo__liste--haut");
  });

  it("s'ouvre vers le bas quand la place est là", async () => {
    horsEcran({ top: 100, bottom: 140 });
    await ouvrir(<Essai parcourir />, plan(PETIT_PLAN));
    await userEvent.click(champ());
    expect((await liste()).className).not.toContain("combo__liste--haut");
  });
});
