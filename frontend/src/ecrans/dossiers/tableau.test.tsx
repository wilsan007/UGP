import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { DOSSIER, listesDossiers } from "../../test/dossiers";
import { monter, nettoyer } from "../../test/monter";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import type { Dossier } from "./donnees";

afterEach(nettoyer);

const COMPTES = [unCompte("gestion", { role: "gestionnaire", centrale: true })];
const ACTIONS = [
  { id: "a1", numero: 1, intitule: "TDR rédigé", poids: 60, dossiers: 1 },
  { id: "a2", numero: 2, intitule: "Avis du bailleur", poids: 40, dossiers: 0 },
];
const PIECES = [{ id: "p1", type: "requete", nom: "requete.pdf", taille: 1000 }];
/** Le dossier avec ses cases : la première a sa preuve, la seconde n'en a pas encore. */
const avecCases = (k: Partial<Dossier> = {}): Dossier => ({
  ...DOSSIER,
  actions: [
    { action_id: "a1", faite: false, preuve_id: "p1" },
    { action_id: "a2", faite: false, preuve_id: null },
  ],
  avancement: 0,
  ...k,
});

const ouvrir = (
  dossier: Dossier = avecCases(),
  reponses: Partial<Pick<FauxServeur, "listes" | "creations" | "modifications" | "suppressions">> = {},
) =>
  monter("/dons/dossiers", {
    comptes: COMPTES,
    connecteComme: "gestion",
    listes: {
      ...listesDossiers(dossier, undefined, PIECES),
      "/actions-financement": () => ({ corps: { lignes: ACTIONS, total: ACTIONS.length } }),
      ...reponses.listes,
    },
    ...reponses,
  });

const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");

describe("le tableau dynamique des financements (repris de Compta)", () => {
  it("porte une colonne par action, la case de chacune et l'avancement du dossier", async () => {
    await ouvrir(avecCases({ avancement: 60 }));
    // les colonnes du dossier (panneau de gauche) et les colonnes d'action (panneau de droite)
    expect(await screen.findByRole("columnheader", { name: "Avancement" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /TDR rédigé/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Avis du bailleur/ })).toBeInTheDocument();
    // la case dont la preuve est posée se coche ; celle sans preuve reste grise
    expect(screen.getByRole("checkbox", { name: "TDR rédigé — FIN-1" })).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "Avis du bailleur — FIN-1" })).toBeDisabled();
    expect(screen.getByTestId("ligne")).toHaveTextContent("60 %");
  });

  it("ajoute autant de colonnes d'action que le gestionnaire en veut", async () => {
    const m = await ouvrir(avecCases(), {
      creations: { "/actions-financement": (c) => ({ statut: 201, corps: { ...c, numero: 3, dossiers: 0 } }) },
    });
    await userEvent.type(await screen.findByLabelText("Nouvelle colonne d'action"), "Visa du DAF");
    await userEvent.click(screen.getByRole("button", { name: "Ajouter la colonne" }));
    await waitFor(() =>
      expect(ecrits(m)[0]).toMatchObject({ methode: "POST", url: "/api/actions-financement" }),
    );
    expect(ecrits(m)[0]?.corps).toMatchObject({ intitule: "Visa du DAF", poids: 100 });
  });

  it("coche la case avec sa preuve, et le dit quand la preuve manque", async () => {
    const m = await ouvrir(avecCases(), {
      modifications: { [`/dossiers/${DOSSIER.id}/actions/a1`]: (c) => ({ corps: { action_id: "a1", ...c } }) },
    });
    await userEvent.click(await screen.findByRole("checkbox", { name: "TDR rédigé — FIN-1" }));
    await waitFor(() =>
      expect(ecrits(m)[0]).toMatchObject({
        methode: "PATCH",
        url: `/api/dossiers/${DOSSIER.id}/actions/a1`,
        corps: { faite: true },
      }),
    );
    // l'action sans preuve ne se coche pas : le bouton dit pourquoi, et joint la pièce
    expect(screen.getByRole("checkbox", { name: "Avis du bailleur — FIN-1" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Preuve de « Avis du bailleur » pour FIN-1" }));
    await screen.findByRole("group", { name: "Joindre la preuve de l'action" });
    await userEvent.selectOptions(screen.getByLabelText("Pièce"), "p1");
    await userEvent.click(screen.getByRole("button", { name: "Joindre la preuve" }));
    await waitFor(() =>
      expect(ecrits(m).at(-1)).toMatchObject({
        url: `/api/dossiers/${DOSSIER.id}/actions/a2`,
        corps: { preuve_id: "p1" },
      }),
    );
  });

  it("retire une colonne d'action", async () => {
    const m = await ouvrir(avecCases(), { suppressions: { "/actions-financement/a2": () => ({ statut: 204, corps: {} }) } });
    await userEvent.click(await screen.findByRole("button", { name: "Retirer la colonne « Avis du bailleur »" }));
    await waitFor(() => expect(ecrits(m)[0]).toMatchObject({ methode: "DELETE", url: "/api/actions-financement/a2" }));
  });

  it("n'affiche rien à cocher tant qu'aucune colonne n'existe, et le dit", async () => {
    await monter("/dons/dossiers", {
      comptes: COMPTES,
      connecteComme: "gestion",
      listes: { ...listesDossiers(DOSSIER), "/actions-financement": () => ({ corps: { lignes: [], total: 0 } }) },
    });
    expect(await screen.findByText("Aucune colonne d'action")).toBeInTheDocument();
  });
});
