import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { monter, nettoyer } from "../../test/monter";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";

afterEach(nettoyer);

const COMPTES = {
  admin: unCompte("admin", { role: "administrateur", centrale: true }),
  decideur: unCompte("decideur", { role: "decideur", centrale: true }),
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true }),
};
const AWA = { id: "u1", courriel: "awa@exemple.test", nom_complet: "Awa Test", fonction: "", entite_id: "e1", entite_nom: "Ministère de l'Environnement", role: "point_focal", is_active: true, last_login: null };
const page = (lignes: unknown[]) => () => ({ corps: { lignes, total: lignes.length } });
const listes: FauxServeur["listes"] = {
  "/utilisateurs": page([AWA]),
  "/entites": page([{ id: "e1", code: "ENV", nom: "Ministère de l'Environnement", type: "ministere", actif: true }]),
  "/circuit": () => ({ corps: [{ id: "c1", rang: 1, libelle: "Visa du ministère", cote: "entite", role: "responsable_entite" }] }),
  "/audit": page([{ id: 7, survenu_le: "2026-03-02T08:00:00Z", acteur: "Awa Test", adresse_ip: null, action: "UPDATE", table_nom: "projet", objet: "P-1", changements: [{ champ: "statut", avant: "actif", apres: "clos", avant_nom: null, apres_nom: null }] }]),
  "/audit/integrite": () => ({ corps: { intacte: true, premiere_ligne_alteree: null } }),
  "/connexions": page([{ id: "s1", utilisateur_id: "u1", acteur: "Awa Test", debut: "2026-03-02T08:00:00Z", derniere_activite: "2026-03-02T08:12:00Z", fin: null, ferme_par: null, adresse_ip: "10.0.0.7", agent: "Mozilla/5.0", resultat: "reussie", motif: "", nb_requetes: 42, expiree: false, duree_secondes: 720 }]),
};
const ouvrir = (chemin: string, qui: keyof typeof COMPTES = "admin", ecritures: Partial<Pick<FauxServeur, "creations" | "modifications" | "suppressions">> = {}) =>
  monter(chemin, { comptes: Object.values(COMPTES), connecteComme: qui, listes, ...ecritures });
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");

it("le gestionnaire ne trouve pas l'écran", async () => {
  await ouvrir("/administration", "gestion");
  expect(await screen.findByRole("heading", { level: 1, name: "Page introuvable" })).toBeInTheDocument();
});

it("le décideur n'y lit que l'audit et vérifie l'intégrité", async () => {
  const m = await ouvrir("/administration?vue=comptes", "decideur");
  expect(await screen.findByText("Projet · P-1")).toBeInTheDocument();
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  expect(screen.queryByText(AWA.courriel)).not.toBeInTheDocument();
  expect(m.serveur.appels.some((a) => a.url.includes("/utilisateurs"))).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Vérifier l'intégrité" }));
  expect(await screen.findByText("Le journal est intact.")).toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
});

it("l'administrateur lit le journal des connexions : qui, d'où, combien de temps", async () => {
  const m = await ouvrir("/administration?vue=connexions");
  expect(await screen.findByText("Awa Test")).toBeInTheDocument();
  expect(screen.getByText("10.0.0.7")).toBeInTheDocument();
  expect(screen.getByText("12 min 0 s")).toBeInTheDocument();
  expect(screen.getByText("42")).toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
});

it("un compte créé montre son mot de passe provisoire une fois", async () => {
  const m = await ouvrir("/administration", "admin", {
    creations: { "/utilisateurs": (c) => ({ statut: 201, corps: { ...c, entite_nom: "Ministère de l'Environnement", mot_de_passe_provisoire: "Provisoire-fictif" } }) },
  });
  expect(await screen.findByText(AWA.courriel)).toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Nouveau compte" }));
  const formulaire = within(screen.getByRole("form"));
  await userEvent.type(formulaire.getByLabelText(/^Courriel/), "n@exemple.test");
  await userEvent.type(formulaire.getByLabelText(/^Nom complet/), "Nouvelle Personne");
  await userEvent.type(formulaire.getByRole("combobox", { name: /^Entité/ }), "Env");
  await screen.findByRole("option", { name: /Ministère de l'Environnement/ });
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await userEvent.selectOptions(formulaire.getByRole("combobox", { name: /^Rôle/ }), "point_focal");
  await userEvent.click(formulaire.getByRole("button", { name: "Enregistrer" }));
  expect(await screen.findByTestId("provisoire")).toHaveTextContent("Provisoire-fictif");
  expect(ecrits(m)[0]?.corps).toMatchObject({ courriel: "n@exemple.test", entite_id: "e1", role: "point_focal" });
  // Ouvrir autre chose efface le secret.
  await userEvent.click(screen.getByRole("button", { name: "Nouveau compte" }));
  expect(screen.queryByTestId("provisoire")).not.toBeInTheDocument();
});

it("la réinitialisation se confirme avant de partir", async () => {
  const m = await ouvrir("/administration", "admin", {
    creations: { "/utilisateurs/u1/reinitialisation": () => ({ corps: { mot_de_passe_provisoire: "Autre-fictif" } }) },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Réinitialiser : Awa Test" }));
  expect(ecrits(m)).toHaveLength(0);
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Réinitialiser" }));
  expect(await screen.findByTestId("provisoire")).toHaveTextContent("Autre-fictif");
});

it("un compte bloqué se débloque sans toucher à son mot de passe", async () => {
  const m = await ouvrir("/administration", "admin", { creations: { "/utilisateurs/u1/deblocage": () => ({ statut: 204, corps: null }) } });
  await userEvent.click(await screen.findByRole("button", { name: "Débloquer : Awa Test" }));
  expect(await screen.findByText("Awa Test : compteur de connexions vidé, une nouvelle tentative est possible.")).toBeInTheDocument();
  expect(ecrits(m).map((a) => a.url)).toEqual([expect.stringContaining("/utilisateurs/u1/deblocage")]);
  expect(screen.queryByTestId("provisoire")).not.toBeInTheDocument();
});

it("une étape du circuit se supprime après confirmation ; un refus se dit", async () => {
  const m = await ouvrir("/administration?vue=circuit", "admin", {
    suppressions: { "/circuit/c1": () => ({ statut: 422, corps: { code: "DERNIERE_ETAPE", message: "Le circuit doit garder au moins une étape.", champ: null } }) },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer : Visa du ministère" }));
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Supprimer" }));
  expect(await screen.findByText("Le circuit doit garder au moins une étape.")).toBeInTheDocument();
  expect(ecrits(m)[0]?.methode).toBe("DELETE");
  expect(await violations(m.rendu.container)).toEqual([]);
});

it("les onglets mènent aux entités et aux référentiels", async () => {
  const m = await ouvrir("/administration?vue=entites");
  expect(await screen.findByText("ENV")).toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
  await userEvent.click(screen.getByRole("tab", { name: "Référentiels" }));
  await waitFor(() => expect(screen.getByRole("link", { name: "Taux de change" })).toHaveAttribute("href", "/besoins/taux"));
  expect(screen.getByRole("link", { name: "Donateurs" })).toBeInTheDocument();
  expect(await violations(m.rendu.container)).toEqual([]);
});
