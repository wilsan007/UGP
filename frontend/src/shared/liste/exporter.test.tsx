import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { capterTelechargements } from "../../test/fichiers";
import { nettoyer } from "../../test/monter";
import { monterTemoin } from "../../test/Temoins";

afterEach(() => {
  vi.restoreAllMocks();
  return nettoyer();
});

const compte = { code: "1011", label: { fr: "Dotation" }, classe: 1, nature: "bilan", sens_normal: "debit", imputable: true, actif: true };

const ouvrir = async (listes = {}) => {
  const m = await monterTemoin("/comptes?q=10", {
    listes: { "/comptes/": () => ({ corps: { total: 1, lignes: [compte] } }), ...listes },
  });
  await screen.findByRole("table");
  return m;
};
const exporter = () => userEvent.click(screen.getByRole("button", { name: "Exporter Excel : Comptes" }));

describe("l'export d'une liste", () => {
  it("demande au serveur le classeur de la même recherche", async () => {
    const noms = capterTelechargements();
    const m = await ouvrir({ "/exports/comptes.xlsx": () => ({ corps: {} }) });
    await exporter();
    await waitFor(() => expect(noms).toHaveLength(1));
    expect(m.serveur.appels.at(-1)?.url).toBe("/api/exports/comptes.xlsx?q=10");
  });

  it("montre le refus du serveur, et l'oublie au nouvel essai", async () => {
    const noms = capterTelechargements();
    let refuse = true;
    await ouvrir({
      "/exports/comptes.xlsx": () => (refuse ? { statut: 422, corps: { code: "X", message: "La liste est trop longue" } } : { corps: {} }),
    });
    await exporter();
    expect(await screen.findByRole("alert")).toHaveTextContent("La liste est trop longue");
    refuse = false;
    await exporter();
    await waitFor(() => expect(noms).toHaveLength(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("n'est pas offert par une liste qui n'a pas de classeur", async () => {
    await monterTemoin("/tiers", { listes: { "/tiers/": () => ({ corps: { total: 1, lignes: [{ code: "F-1", nom: "A", nature: "autre", actif: true }] } }) } });
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: /Exporter/ })).not.toBeInTheDocument();
  });
});
