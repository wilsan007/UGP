import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { monter, nettoyer } from "../../test/monter";
import { PROJET } from "../../test/projets";
import { unCompte } from "../../test/serveur";
import { TABLEAU, VIDE } from "../../test/tableau";
import type { Tableau } from "./donnees";

afterEach(nettoyer);

const ouvrir = async (tableau: Tableau = TABLEAU, chemin = "/tableau-de-bord") => {
  const m = await monter(chemin, {
    comptes: [unCompte("amina")],
    connecteComme: "amina",
    listes: { "/tableau-de-bord": () => ({ corps: tableau }) },
  });
  await screen.findByRole("heading", { level: 2, name: "Projets" });
  return m;
};
const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");

describe("la liste « À faire »", () => {
  it("mène à chaque chose à faire, avec son projet, son trimestre et son état", async () => {
    await ouvrir();
    const zone = screen.getByRole("region", { name: "À faire" });
    expect(within(zone).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Demandes à signer (1)",
      "Mises à jour à remplir (1)",
      "PTBA à terminer (1)",
    ]);
    expect(within(zone).getByRole("link", { name: "D-2026-00001 — Pompes" })).toHaveAttribute("href", "/decaissements/dec-1");
    expect(within(zone).getAllByRole("link", { name: "P-1 — Forages ruraux" })[0]).toHaveAttribute(
      "href",
      `/projets/${PROJET.id}/mise-a-jour?annee=2026&trimestre=3`,
    );
    expect(net(zone.textContent)).toContain("T3 2026 · Rejetée");
    expect(net(zone.textContent)).toContain("PTBA 2026, version 2 · Brouillon");
  });

  it("se déplie au-delà de cinq lignes", async () => {
    const signatures = Array.from({ length: 7 }, (_, i) => ({ ...TABLEAU.a_faire.signatures[0]!, id: `d${i}`, numero: `D-${i}` }));
    await ouvrir({ ...TABLEAU, a_faire: { ...VIDE.a_faire, signatures } });
    expect(screen.queryByRole("link", { name: "D-6 — Pompes" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Afficher les 7" }));
    expect(screen.getByRole("link", { name: "D-6 — Pompes" })).toBeInTheDocument();
  });

  it("le dit quand rien n'attend", async () => {
    await ouvrir({ ...TABLEAU, a_faire: VIDE.a_faire });
    expect(screen.getByText("Rien ne vous attend pour le moment.")).toBeInTheDocument();
  });
});

describe("les chiffres", () => {
  it("donne les quatre montants par devise, puis le total converti", async () => {
    const m = await ouvrir();
    const zone = screen.getByRole("region", { name: "Montants" });
    expect(net(zone.textContent)).toContain("Accordé1 000,00USDAu total 177 721,00DJF");
    expect(net(zone.textContent)).toContain("Reste à recevoir400,00USD");
    expect(net(screen.getByTestId("projet").textContent)).toContain("CritiqueJalon « Livraison » en retard de 900 jours.35,0 %1 sur 4 Activités terminées7,2 %");
    expect(screen.getByText("Banque fictive").closest("li")?.querySelector<HTMLElement>(".tableau__jauge > span")?.style.inlineSize).toBe("100%");
    expect(screen.getByText("Fonds fictif").closest("li")?.querySelector<HTMLElement>(".tableau__jauge > span")?.style.inlineSize).toBe("25%");
    expect(net(screen.getByText("Sans taux").closest("li")?.textContent)).toContain("Taux de change manquant");
    expect(net(screen.getByTestId("execution").textContent)).toContain("10,0 %");
    expect(screen.getByRole("heading", { name: "PTBA non approuvés (1)" })).toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("un taux manquant se dit : aucun total, jamais un zéro", async () => {
    await ouvrir({ ...TABLEAU, total_converti: null });
    expect(screen.getByText(/il n'y a pas de total converti/)).toBeInTheDocument();
    expect(screen.queryByText(/Au total/)).not.toBeInTheDocument();
  });

  it("nomme la devise sans taux, plutôt que de dire seulement qu'un taux manque", async () => {
    await ouvrir({ ...TABLEAU, total_converti: null, devises_sans_taux: ["EUR"] });
    expect(screen.getByText("Aucun taux pour EUR : il n'y a pas de total converti.")).toBeInTheDocument();
  });

  it("dit d'où vient le total converti : le taux employé et sa date", async () => {
    await ouvrir();
    const zone = screen.getByRole("region", { name: "Montants" });
    await userEvent.click(within(zone).getByText("Taux de change appliqués"));
    expect(within(zone).getByText("1 USD = 177.721 DJF (taux du 01/01/2026)")).toBeInTheDocument();
  });
});

describe("les états de la page", () => {
  it("sans don ni projet, dit quoi faire", async () => {
    const m = await monter("/tableau-de-bord", { comptes: [unCompte("amina")], connecteComme: "amina", listes: { "/tableau-de-bord": () => ({ corps: VIDE }) } });
    expect(await screen.findByText("Aucun don ni projet à suivre pour l'instant.")).toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("une erreur se lit et se réessaie", async () => {
    let panne = true;
    await monter("/tableau-de-bord", {
      comptes: [unCompte("amina")],
      connecteComme: "amina",
      listes: { "/tableau-de-bord": () => (panne ? { statut: 500, corps: { code: "ERREUR", message: "Panne." } } : { corps: VIDE }) },
    });
    const reessayer = await screen.findByRole("button", { name: "Réessayer" });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    panne = false;
    await userEvent.click(reessayer);
    expect(await screen.findByText("Aucun don ni projet à suivre pour l'instant.")).toBeInTheDocument();
  });
});

describe("le rapport de synthèse", () => {
  it("porte le périmètre, la date et la date des taux, sans la liste « À faire », et s'imprime", async () => {
    const imprimer = vi.fn();
    vi.stubGlobal("print", imprimer);
    const m = await ouvrir(TABLEAU, "/tableau-de-bord/rapport");
    expect(screen.getByText("Tous les ministères · au 29/12/2026 · taux de change du 01/01/2026")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "À faire" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Imprimer" }));
    expect(imprimer).toHaveBeenCalledOnce();
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("montre tous les projets", async () => {
    const projets = Array.from({ length: 14 }, (_, i) => ({ ...TABLEAU.projets[0]!, id: `p${i}`, code: `P-${i}` }));
    await ouvrir({ ...TABLEAU, projets }, "/tableau-de-bord/rapport");
    expect(screen.getAllByTestId("projet")).toHaveLength(14);
  });
});
