import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { nettoyer } from "../../test/monter";
import { monterComposant } from "../../test/monterComposant";
import type { Reponses } from "../../test/monterComposant";
import type { FauxServeur } from "../../test/serveur";
import { Fiche } from "./Fiche";
import type { ChampFiche, ProprietesFiche } from "./Fiche";

afterEach(nettoyer);

const CHAMPS: ChampFiche[] = [
  { nom: "code", etiquette: "Code", genre: "texte", obligatoire: true, immuable: true, parite: "M02-E-001" },
  { nom: "nom", etiquette: "Nom", genre: "texte", obligatoire: true },
  {
    nom: "nature",
    etiquette: "Nature",
    genre: "choix",
    propose: "autre",
    choix: [
      { valeur: "autre", libelle: "Autre" },
      { valeur: "personnel", libelle: "Personnel" },
    ],
  },
  { nom: "actif", etiquette: "Actif", genre: "booleen", propose: true, grise: ({ mode }) => mode !== "modification" },
  { nom: "rang", etiquette: "Rang", genre: "texte", grise: true },
];

const F1 = { code: "F-1", nom: "Maison A", nature: "personnel", actif: false, rang: "7" };

const vue = (corps: Record<string, unknown>) => ({ ...F1, ...corps });

async function ouvrir(proprietes: Partial<ProprietesFiche> = {}, reponses: Reponses = {}) {
  const onFermer = vi.fn();
  const onSaisie = vi.fn();
  const m = await monterComposant(
    <Fiche
      titre="Fiche tiers"
      collection="/tiers/"
      champs={CHAMPS}
      initial={F1}
      droits={{ ajouter: true, modifier: true, dupliquer: true, supprimer: true }}
      duplication={{ chemin: (code) => `/tiers/${code}/dupliquer/`, champs: ["code", "nom", "nature"] }}
      onFermer={onFermer}
      onSaisie={onSaisie}
      {...proprietes}
    />,
    reponses,
  );
  await screen.findByRole("form", { name: /Fiche tiers/ });
  return { ...m, onFermer, onSaisie };
}

const bouton = (nom: string) => screen.getByRole("button", { name: nom });
const champ = (nom: string) =>
  screen.getByRole(nom === "Actif" ? "checkbox" : nom === "Nature" ? "combobox" : "textbox", { name: nom });
const envois = (m: { serveur: FauxServeur }) =>
  m.serveur.appels.filter((a) => a.methode !== "GET" && !a.url.endsWith("/connexion"));

describe("la fiche : consultation", () => {
  it("montre l'enregistrement, tous les champs grisés, et les boutons standard", async () => {
    await ouvrir();
    expect(champ("Code")).toHaveValue("F-1");
    expect(champ("Code")).toHaveAttribute("readonly");
    expect(champ("Nom")).toHaveAttribute("readonly");
    expect(champ("Nature")).toBeDisabled();
    expect(champ("Actif")).toBeDisabled();
    for (const nom of ["Ajouter", "Modifier", "Dupliquer", "Supprimer", "Fermer"]) expect(bouton(nom)).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Valider" })).not.toBeInTheDocument();
  });

  it("ne montre que les actions accordées", async () => {
    await ouvrir({ droits: {} });
    for (const nom of ["Ajouter", "Modifier", "Dupliquer", "Supprimer"]) {
      expect(screen.queryByRole("button", { name: nom })).not.toBeInTheDocument();
    }
    expect(bouton("Fermer")).toBeInTheDocument();
  });

  it("déclare sur chaque champ son état et son identifiant de parité", async () => {
    const m = await ouvrir();
    const porteur = m.rendu.container.querySelector('[data-parite="M02-E-001"]') as HTMLElement;
    expect(porteur).toContainElement(champ("Code"));
    expect(porteur).toHaveAttribute("data-etat", "grise");
    await userEvent.click(bouton("Ajouter"));
    expect(porteur).toHaveAttribute("data-etat", "obligatoire");
    expect(champ("Nature").closest("[data-etat]")).toHaveAttribute("data-etat", "propose");
    expect(champ("Rang").closest("[data-etat]")).toHaveAttribute("data-etat", "grise");
  });

  it("Entrée ne valide rien en consultation", async () => {
    const m = await ouvrir();
    await userEvent.type(champ("Nom"), "{Enter}");
    expect(envois(m)).toEqual([]);
  });

  it("Échap ferme sans question", async () => {
    const m = await ouvrir();
    await userEvent.keyboard("{Escape}");
    expect(m.onFermer).toHaveBeenCalledTimes(1);
  });
});

describe("la fiche : modifier, valider, annuler", () => {
  it("libère les champs sauf le code et les champs grisés, et place le curseur", async () => {
    const m = await ouvrir();
    await userEvent.click(bouton("Modifier"));
    expect(champ("Nom")).toHaveFocus();
    expect(champ("Nom")).not.toHaveAttribute("readonly");
    expect(champ("Code")).toHaveAttribute("readonly");
    expect(champ("Rang")).toHaveAttribute("readonly");
    expect(champ("Actif")).toBeEnabled();
    expect(screen.getByText("Mode modification")).toBeInTheDocument();
    expect(m.onSaisie).toHaveBeenLastCalledWith(true);
    // Le bouton « Modifier » ne devient pas « Valider » sous le clic : rien n'est parti.
    expect(envois(m)).toEqual([]);
  });

  it("valide par PATCH sans le code ni les champs grisés, puis revient en consultation", async () => {
    const m = await ouvrir({}, { modifications: { "/tiers/F-1/": (c) => ({ statut: 200, corps: vue(c) }) } });
    await userEvent.click(bouton("Modifier"));
    await userEvent.clear(champ("Nom"));
    await userEvent.type(champ("Nom"), "Maison B");
    await userEvent.click(bouton("Valider"));
    expect(await screen.findByText("F-1 enregistré.")).toBeInTheDocument();
    expect(envois(m).map((a) => [a.methode, a.corps])).toEqual([
      ["PATCH", { nom: "Maison B", nature: "personnel", actif: false }],
    ]);
    expect(champ("Nom")).toHaveValue("Maison B");
    expect(champ("Nom")).toHaveAttribute("readonly");
    expect(bouton("Modifier")).toHaveFocus();
    expect(m.onSaisie).toHaveBeenLastCalledWith(false);
  });

  it("annule : les valeurs d'avant reviennent, rien n'est envoyé", async () => {
    const m = await ouvrir();
    await userEvent.click(bouton("Modifier"));
    await userEvent.type(champ("Nom"), " bis");
    await userEvent.click(bouton("Annuler"));
    expect(champ("Nom")).toHaveValue("Maison A");
    expect(champ("Nom")).toHaveAttribute("readonly");
    expect(envois(m)).toEqual([]);
    expect(bouton("Modifier")).toHaveFocus();
  });

  it("refuse un champ obligatoire vide avant tout envoi", async () => {
    const m = await ouvrir();
    await userEvent.click(bouton("Modifier"));
    await userEvent.clear(champ("Nom"));
    await userEvent.click(bouton("Valider"));
    expect(screen.getByRole("alert")).toHaveTextContent("Ce champ est obligatoire.");
    expect(champ("Nom")).toHaveAttribute("aria-invalid", "true");
    expect(champ("Nom")).toHaveFocus();
    expect(envois(m)).toEqual([]);
  });

  it("monte le refus du serveur sous le champ visé et garde la saisie", async () => {
    await ouvrir(
      {},
      {
        modifications: {
          "/tiers/F-1/": () => ({ statut: 422, corps: { code: "REGLE_INVALIDE", message: "Nom déjà pris", champ: "nom" } }),
        },
      },
    );
    await userEvent.click(bouton("Modifier"));
    await userEvent.type(champ("Nom"), " bis");
    await userEvent.click(bouton("Valider"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nom déjà pris");
    expect(champ("Nom")).toHaveValue("Maison A bis");
    expect(bouton("Valider")).toBeInTheDocument();
  });

  it("un double « Entrée » n'enregistre qu'une fois", async () => {
    const m = await ouvrir({}, { modifications: { "/tiers/F-1/": (c) => ({ statut: 200, corps: vue(c) }) } });
    let liberer = () => {};
    m.serveur.retard = new Promise<void>((fin) => (liberer = fin));
    await userEvent.click(bouton("Modifier"));
    await userEvent.type(champ("Nom"), "{Enter}{Enter}");
    await act(async () => liberer());
    await screen.findByText("F-1 enregistré.");
    expect(envois(m)).toHaveLength(1);
  });
});

describe("la fiche : pendant un envoi", () => {
  it("ni annuler, ni fermer, ni changer de mode : la réponse n'est pas encore connue", async () => {
    const m = await ouvrir({}, { modifications: { "/tiers/F-1/": (c) => ({ statut: 200, corps: vue(c) }) } });
    let liberer = () => {};
    m.serveur.retard = new Promise<void>((fin) => (liberer = fin));
    await userEvent.click(bouton("Modifier"));
    await userEvent.type(champ("Nom"), " bis");
    await userEvent.click(bouton("Valider"));
    await userEvent.click(bouton("Annuler"));
    await userEvent.click(bouton("Fermer"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(m.onFermer).not.toHaveBeenCalled();
    expect(champ("Nom")).toHaveValue("Maison A bis");
    await act(async () => liberer());
    expect(await screen.findByText("F-1 enregistré.")).toBeInTheDocument();
  });
});

describe("la fiche : ajouter et dupliquer", () => {
  it("ajoute : champs vides ou proposés, POST, puis consultation du nouvel élément", async () => {
    const m = await ouvrir({}, { creations: { "/tiers/": (c) => ({ statut: 201, corps: { ...c, actif: true } }) } });
    await userEvent.click(bouton("Ajouter"));
    expect(screen.getByText("Mode ajout")).toBeInTheDocument();
    expect(champ("Code")).toHaveFocus();
    expect(champ("Code")).toHaveValue("");
    expect(champ("Nature")).toHaveValue("autre");
    expect(champ("Actif")).toBeChecked();
    expect(champ("Actif")).toBeDisabled();
    await userEvent.type(champ("Code"), "F-2");
    await userEvent.type(champ("Nom"), "Maison C");
    await userEvent.click(bouton("Valider"));
    expect(await screen.findByText("F-2 enregistré.")).toBeInTheDocument();
    expect(envois(m)[0]?.corps).toEqual({ code: "F-2", nom: "Maison C", nature: "autre" });
    expect(champ("Code")).toHaveValue("F-2");
    expect(champ("Code")).toHaveAttribute("readonly");
  });

  it("une valeur proposée suit les champs dont elle dépend tant qu'on ne l'a pas touchée", async () => {
    await ouvrir({
      initial: null,
      champs: [
        { nom: "code", etiquette: "Code", genre: "texte" },
        { nom: "nom", etiquette: "Nom", genre: "texte", propose: ({ valeurs }) => `Tiers ${String(valeurs.code)}` },
      ],
    });
    await userEvent.type(champ("Code"), "A1");
    expect(champ("Nom")).toHaveValue("Tiers A1");
    await userEvent.clear(champ("Nom"));
    await userEvent.type(champ("Nom"), "Libre");
    await userEvent.type(champ("Code"), "2");
    expect(champ("Nom")).toHaveValue("Libre");
  });

  it("ouverte sans enregistrement, elle est en ajout et « Annuler » la ferme", async () => {
    const m = await ouvrir({ initial: null });
    expect(screen.getByText("Mode ajout")).toBeInTheDocument();
    await userEvent.click(bouton("Annuler"));
    expect(m.onFermer).toHaveBeenCalled();
  });

  it("duplique : copie sans le code, sur la route de duplication, avec les seuls champs admis", async () => {
    const m = await ouvrir(
      {},
      { creations: { "/tiers/F-1/dupliquer/": (c) => ({ statut: 201, corps: vue({ ...c, actif: true }) }) } },
    );
    await userEvent.click(bouton("Dupliquer"));
    expect(screen.getByText("Mode duplication")).toBeInTheDocument();
    expect(champ("Code")).toHaveValue("");
    expect(champ("Nom")).toHaveValue("Maison A");
    expect(champ("Nature")).toHaveValue("personnel");
    // La copie n'emporte pas ce que le serveur ne recopie pas : la valeur proposée s'affiche, grisée.
    expect(champ("Actif")).toBeChecked();
    expect(champ("Actif")).toBeDisabled();
    await userEvent.type(champ("Code"), "F-3");
    await userEvent.click(bouton("Valider"));
    await screen.findByText("F-3 enregistré.");
    expect(envois(m)[0]?.corps).toEqual({ code: "F-3", nom: "Maison A", nature: "personnel" });
  });
});

describe("la fiche : supprimer", () => {
  const MOTIF = "Le tiers F-1 ne se supprime pas : il est utilisé ailleurs";

  it("demande confirmation ; « Non » ne supprime rien", async () => {
    const m = await ouvrir();
    await userEvent.click(bouton("Supprimer"));
    const question = screen.getByRole("alertdialog", { name: "Supprimer F-1 ?" });
    expect(within(question).getByRole("button", { name: "Non, garder" })).toHaveFocus();
    await userEvent.click(within(question).getByRole("button", { name: "Non, garder" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(bouton("Supprimer")).toHaveFocus();
    expect(envois(m)).toEqual([]);
  });

  it("Échap dans la confirmation renonce sans fermer la fiche", async () => {
    const m = await ouvrir();
    await userEvent.click(bouton("Supprimer"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(m.onFermer).not.toHaveBeenCalled();
  });

  it("supprime après « Oui », le dit, et ne garde rien à l'écran", async () => {
    const m = await ouvrir(
      {},
      { suppressions: { "/tiers/F-1/": () => ({ statut: 200, corps: { code: "F-1", supprime: true } }) } },
    );
    await userEvent.click(bouton("Supprimer"));
    await userEvent.click(bouton("Oui, supprimer"));
    expect(await screen.findByText("F-1 supprimé.")).toBeInTheDocument();
    expect(envois(m).map((a) => a.methode)).toEqual(["DELETE"]);
    expect(champ("Code")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Modifier" })).not.toBeInTheDocument();
    expect(bouton("Ajouter")).toHaveFocus();
  });

  it("affiche le motif du refus du serveur et garde l'élément", async () => {
    await ouvrir(
      {},
      { suppressions: { "/tiers/F-1/": () => ({ statut: 422, corps: { code: "REGLE_INVALIDE", message: MOTIF } }) } },
    );
    await userEvent.click(bouton("Supprimer"));
    await userEvent.click(bouton("Oui, supprimer"));
    expect(await screen.findByRole("alert")).toHaveTextContent(MOTIF);
    expect(champ("Code")).toHaveValue("F-1");
    expect(bouton("Supprimer")).toBeEnabled();
  });
});

describe("la fiche : saisie non enregistrée", () => {
  const salir = async () => {
    await userEvent.click(bouton("Modifier"));
    await userEvent.type(champ("Nom"), " bis");
  };

  it("fermer avertit ; continuer garde la saisie", async () => {
    const m = await ouvrir();
    await salir();
    await userEvent.click(bouton("Fermer"));
    const question = screen.getByRole("alertdialog", { name: "Abandonner la saisie ?" });
    await userEvent.click(within(question).getByRole("button", { name: "Continuer la saisie" }));
    expect(m.onFermer).not.toHaveBeenCalled();
    expect(champ("Nom")).toHaveValue("Maison A bis");
  });

  it("Échap avertit aussi ; abandonner ferme", async () => {
    const m = await ouvrir();
    await salir();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(bouton("Abandonner"));
    expect(m.onFermer).toHaveBeenCalledTimes(1);
  });

  it("sans changement, fermer ne demande rien", async () => {
    const m = await ouvrir();
    await userEvent.click(bouton("Modifier"));
    await userEvent.click(bouton("Fermer"));
    expect(m.onFermer).toHaveBeenCalledTimes(1);
  });

  it("quitter la page avertit avant de partir", async () => {
    const m = await ouvrir();
    await salir();
    act(() => m.routeur.history.push("/ailleurs"));
    const question = await screen.findByRole("alertdialog", { name: "Abandonner la saisie ?" });
    expect(screen.queryByText("/ailleurs")).not.toBeInTheDocument();
    await userEvent.click(within(question).getByRole("button", { name: "Abandonner" }));
    expect(await screen.findByText("/ailleurs")).toBeInTheDocument();
  });

  it("sans saisie, quitter la page ne demande rien", async () => {
    const m = await ouvrir();
    act(() => m.routeur.history.push("/ailleurs"));
    expect(await screen.findByText("/ailleurs")).toBeInTheDocument();
  });
});

describe("la fiche : zone de liste liée et accessibilité", () => {
  it("une zone de liste alimentée par un autre module s'affiche en consultation et se renvoie", async () => {
    const champs: ChampFiche[] = [
      { nom: "code", etiquette: "Code", genre: "texte", immuable: true },
      {
        nom: "compte",
        etiquette: "Compte",
        genre: "combo",
        source: { chemin: "/comptes/", option: (c: { code: string }) => ({ code: c.code, libelle: c.code }) },
      },
    ];
    const m = await ouvrir(
      { champs, initial: { code: "BQ", compte: "5211" } },
      { modifications: { "/tiers/BQ/": (c) => ({ statut: 200, corps: { code: "BQ", ...c } }) } },
    );
    expect(screen.getByRole("textbox", { name: "Compte" })).toHaveValue("5211");
    await userEvent.click(bouton("Modifier"));
    expect(screen.getByRole("combobox", { name: "Compte" })).toHaveValue("5211");
    await userEvent.click(bouton("Valider"));
    await screen.findByText("BQ enregistré.");
    expect(envois(m)[0]?.corps).toEqual({ compte: "5211" });
  });

  it("n'a aucune violation d'accessibilité, en consultation, en saisie et en confirmation", async () => {
    const m = await ouvrir();
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(bouton("Ajouter"));
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(bouton("Annuler"));
    await userEvent.click(bouton("Supprimer"));
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});
