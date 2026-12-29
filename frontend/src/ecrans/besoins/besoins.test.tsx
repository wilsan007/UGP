import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { listesBesoins } from "../../test/besoins";
import { monter, nettoyer } from "../../test/monter";
import { PROJET } from "../../test/projets";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";

afterEach(nettoyer);

const COMPTES = {
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true }),
  decideur: unCompte("decideur", { role: "decideur", centrale: true }),
  focal: unCompte("focal", { role: "point_focal" }),
};
const ouvrir = (chemin: string, qui: keyof typeof COMPTES = "gestion", creations: FauxServeur["creations"] = {}, modifications: FauxServeur["modifications"] = {}) =>
  monter(chemin, { comptes: Object.values(COMPTES), connecteComme: qui, listes: listesBesoins(), creations, modifications });
const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");
const saisir = async (etiquette: string | RegExp, texte: string) => userEvent.type(within(screen.getByRole("form")).getByLabelText(etiquette), texte);

it("un ministère ne trouve pas l'écran", async () => {
  await ouvrir("/besoins", "focal");
  expect(await screen.findByRole("heading", { level: 1 })).not.toHaveTextContent("Besoins de financement");
});

it("donne les chiffres par domaine ; un taux manquant se dit et mène aux taux, jamais un zéro", async () => {
  const m = await ouvrir("/besoins");
  const [eau, sante] = await screen.findAllByTestId("ligne");
  await waitFor(() => expect(net(eau?.textContent)).toContain("Eau900 000 000DJF300 000 000DJF600 000 000DJF33,3 %"));
  expect(net(sante?.textContent)).toContain("500DJFTaux de change manquantTaux de change manquantTaux de change manquant");
  expect(screen.getByRole("alert")).toHaveTextContent("Aucun taux de change pour : EUR");
  expect(await violations(m.rendu.container)).toEqual([]);
  await userEvent.click(screen.getByRole("link", { name: "Saisir un taux" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Taux de change" })).toBeInTheDocument();
});

it("le détail montre besoins et projets, et la gestion ajoute un besoin dans ce domaine", async () => {
  const m = await ouvrir(`/besoins/${PROJET.domaine_id}`, "gestion", { "/besoins": (c) => ({ statut: 201, corps: c }) });
  expect(await screen.findByText("Plan eau")).toBeInTheDocument();
  expect(await screen.findByRole("link", { name: "P-1 — Forages ruraux" })).toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Nouveau besoin" }));
  await saisir(/^Intitulé/, "Forages");
  await saisir(/^Montant \(DJF\)/, "1000");
  await saisir(/^Année de début/, "2027");
  await saisir(/^Année de fin/, "2028");
  await saisir(/^Source/, "Plan national");
  await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await screen.findByText(/Forages/, { selector: ".message span" });
  expect(ecrits(m)[0]?.corps).toMatchObject({ domaine_id: PROJET.domaine_id, montant: "1000", annee_debut: 2027, annee_fin: 2028, intitule: "Forages" });
});

it("le décideur lit sans écrire", async () => {
  await ouvrir(`/besoins/${PROJET.domaine_id}`, "decideur");
  await screen.findByText("Plan eau");
  expect(screen.queryByRole("button", { name: /Nouveau besoin|Modifier/ })).not.toBeInTheDocument();
});

it("un taux s'ajoute avec sa source, pour une autre devise que celle de référence", async () => {
  const m = await ouvrir("/besoins/taux", "gestion", { "/taux": (c) => ({ statut: 201, corps: c }) });
  expect(net((await screen.findByTestId("ligne")).textContent)).toContain("177,721");
  await userEvent.click(screen.getByRole("button", { name: "Nouveau taux" }));
  const devise = within(screen.getByRole("form")).getByRole("combobox", { name: /^Devise/ });
  expect(within(devise).queryByRole("option", { name: /DJF/ })).not.toBeInTheDocument();
  await userEvent.selectOptions(devise, "USD");
  await userEvent.type(within(screen.getByRole("form")).getByLabelText(/^Date du taux/), "2026-12-01");
  await saisir(/^Valeur en DJF/, "178,5");
  await saisir(/^Source/, "Banque centrale");
  await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(ecrits(m)[0]?.corps).toMatchObject({ devise: "USD", taux: "178.5", source: "Banque centrale" }));
  expect(await violations(m.rendu.container)).toEqual([]);
});

it("une liste coupée par le serveur le dit", async () => {
  const listes = listesBesoins();
  const besoins = listes["/besoins"]!;
  const coupee: FauxServeur["listes"] = { ...listes, "/besoins": (...args) => { const r = besoins(...args); return { ...r, corps: { ...(r.corps as object), total: 63 } }; } };
  await monter(`/besoins/${PROJET.domaine_id}`, { comptes: Object.values(COMPTES), connecteComme: "gestion", listes: coupee });
  expect(await screen.findByText("1 lignes affichées sur 63.")).toBeInTheDocument();
});
