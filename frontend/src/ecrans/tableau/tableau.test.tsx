import { screen, waitFor, within } from "@testing-library/react";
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
  await screen.findByRole("heading", { level: 2, name: "Montants" });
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
  it("dit inconnu ce que le PIP ne renseigne pas, et rapporte alors le décaissé à l'accordé", async () => {
    const chiffres = [{ devise: "DJF", accorde: "1000.00", recu: "0", engage: "0", depense: "180.00" }];
    await ouvrir({ ...TABLEAU, chiffres, total_converti: chiffres[0]!, non_renseignes: ["recu", "engage"] });
    const cases = screen.getAllByTestId("case").map((c) => net(c.textContent));
    expect(cases[1]).toBe("ReçuNon renseigné dans le PIP");
    expect(cases[2]).toBe("En cours de paiementNon renseigné dans le PIP");
    expect(cases[3]).toContain("18 %du montant accordé");
  });
  it("donne les quatre montants par devise, puis le total converti", async () => {
    const m = await ouvrir();
    const zone = screen.getByRole("region", { name: "Montants" });
    expect(net(zone.textContent)).toContain("Accordé1 000,00USDAu total 177 721,00DJF");
    expect(within(zone).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Accordé", "Reçu", "En cours de paiement", "Décaissé"]);
    expect(net(screen.getByTestId("projet").textContent)).toContain("CritiqueJalon « Livraison » en retard de 900 jours.900,00USD250,00USD7,2 %35,0 %1 sur 4 Activités terminées");
    expect(screen.getByText("Banque fictive").closest("li")?.querySelector<HTMLElement>(".tableau__jauge > span")?.style.inlineSize).toBe("100%");
    expect(screen.getByText("Fonds fictif").closest("li")?.querySelector<HTMLElement>(".tableau__jauge > span")?.style.inlineSize).toBe("25%");
    expect(net(screen.getByText("Sans taux").closest("li")?.textContent)).toContain("Taux de change manquant");
    expect(net(screen.getByTestId("execution").textContent)).toContain("10,0 %");
    expect(screen.getByRole("heading", { name: "PTBA non approuvés (1)" })).toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("compte cinq ans par défaut, et laisse remonter plus loin ou tout prendre", async () => {
    const annee = new Date().getFullYear();
    const demandes: (string | null)[] = [];
    await monter("/tableau-de-bord", {
      comptes: [unCompte("amina")],
      connecteComme: "amina",
      listes: {
        "/tableau-de-bord": (recherche) => {
          demandes.push(recherche.get("depuis"));
          const depuis = recherche.get("depuis");
          return { corps: { ...TABLEAU, periode: { depuis: depuis ? Number(depuis) : null, premiere_annee: annee - 8 } } };
        },
      },
    });
    const choix = await screen.findByRole("combobox", { name: "Période des montants" });
    expect(choix).toHaveValue(String(annee - 4));
    expect(demandes).toEqual([String(annee - 4)]);
    expect(within(choix).getAllByRole("option")).toHaveLength(10); // neuf années, puis tout
    const montants = screen.getByRole("region", { name: "Montants" });
    expect(within(montants).getAllByText("du montant reçu")).toHaveLength(2); // aussi sur une période
    const taux = screen.getByRole("region", { name: "Taux clés" });
    expect(within(taux).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Avancement réel", "Plan de l'année exécuté", "Projets en alerte"]);
    await userEvent.selectOptions(choix, "tout");
    await waitFor(() => expect(demandes.at(-1)).toBeNull());
    expect(await within(montants).findAllByText("du montant accordé")).toHaveLength(1); // le reçu
    expect(within(montants).getAllByText("du montant reçu")).toHaveLength(2); // en cours de paiement, décaissé
  });

  it("un taux manquant se dit : aucun total, jamais un zéro", async () => {
    await ouvrir({ ...TABLEAU, total_converti: null, en_cours: { ...TABLEAU.en_cours, total_converti: null } });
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

describe("les points de vigilance", () => {
  it("donne six points, chacun avec le chemin pour agir", async () => {
    const m = await ouvrir();
    const zone = screen.getByRole("region", { name: "Points de vigilance" });
    expect(within(zone).getAllByTestId("point")).toHaveLength(6);
    expect(within(zone).getByRole("link", { name: "DON-1" })).toHaveAttribute("href", "/dons/don-1?vue=versements");
    expect(within(zone).getByRole("link", { name: "FIN-1" })).toHaveAttribute("href", "/dons/dossiers/dos-1");
    expect(within(zone).getByRole("link", { name: "D-2026-00001" })).toHaveAttribute("href", "/decaissements/dec-1");
    expect(within(zone).getByRole("link", { name: "P-1 — Forages en service" })).toHaveAttribute("href", `/projets/${PROJET.id}?vue=resultats`);
    expect(net(zone.textContent)).toContain("12 jours de retard");
    expect(net(zone.textContent)).toContain("finie depuis 3 jours");
    expect(net(zone.textContent)).toContain("Taux de change manquant"); // jamais un zéro à la place d'un total inconnu
    expect(net(zone.textContent)).toContain("33,3 %");
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("le dit quand il n'y a rien à signaler, sans inventer de taux", async () => {
    await ouvrir({ ...TABLEAU, vigilance: VIDE.vigilance });
    const zone = screen.getByRole("region", { name: "Points de vigilance" });
    expect(within(zone).getAllByText("Rien à signaler")).toHaveLength(4);
    expect(within(zone).getByText("Aucun indicateur de résultat saisi")).toBeInTheDocument();
    expect(within(zone).queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("les trois temps", () => {
  const CLOS = {
    ...TABLEAU.projets[0]!,
    id: "clos-1",
    code: "P-0",
    intitule: "Dispensaires",
    statut: "clos" as const,
    montants: [{ devise: "USD", mobilise: "400.00", decaisse: "340.00", realloue: "50.00", reste: "10.00" }],
  };
  const COMPLET: Tableau = { ...TABLEAU, projets: [...TABLEAU.projets, CLOS], clos: { chiffres: CLOS.montants, total_converti: null } };

  it("à venir : ce qui est mobilisé et reste à mobiliser, qui demande quoi, et ses documents", async () => {
    const m = await ouvrir(COMPLET);
    await userEvent.click(screen.getByRole("tab", { name: "À venir" }));
    expect(net((await screen.findByTestId("couverture")).textContent)).toBe("Eau900 000,00DJF300 000,00DJF600 000,00DJF33,3 %");
    const [eau, national] = screen.getAllByTestId("ministeres");
    expect(net(eau?.textContent)).toContain("Taux de change manquant"); // un prêt sans taux : jamais zéro
    expect(net(national?.textContent)).toContain("Besoin national2 · 50 000,00DJF");
    expect(screen.getByRole("link", { name: "FIN-1 — Forages" })).toHaveAttribute("href", "/dons/dossiers/dos-1");
    expect(screen.getByRole("link", { name: "Documents de FIN-1 (2)" })).toHaveAttribute("href", "/dons/dossiers/dos-1?vue=documents");
    expect(screen.queryByTestId("projet")).not.toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("en cours : mobilisé, reçu, décaissé, sans les projets clos", async () => {
    await ouvrir(COMPLET);
    expect(screen.getAllByTestId("projet")).toHaveLength(1);
    expect(net(screen.getByTestId("bilan").textContent)).toContain("Reçu600,00USDAu total 106 632,60DJF");
    expect(screen.getByRole("link", { name: "Documents de P-1 (3)" })).toHaveAttribute("href", `/projets/${PROJET.id}?vue=documents`);
  });

  it("clos : mobilisé, décaissé, réalloué et ce qui reste à réallouer", async () => {
    const m = await ouvrir(COMPLET, "/tableau-de-bord?vue=clos");
    expect(net((await screen.findByTestId("clos-projets")).textContent)).toContain("400,00USD340,00USD50,00USD10,00USD");
    expect(net(screen.getByTestId("bilan").textContent)).toContain("Réalloué50,00USDTaux de change manquant");
    expect(screen.queryByTestId("projet")).not.toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("changer de temps garde la page là où elle est : ni retour en haut ni nouvelle demande", async () => {
    const m = await ouvrir(COMPLET);
    const demandes = () => m.serveur.appels.filter((a) => a.url.includes("/tableau-de-bord")).length;
    const avant = demandes();
    const remonter = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    for (const nom of ["À venir", "Clos", "En cours"]) {
      await userEvent.click(screen.getByRole("tab", { name: nom }));
      await waitFor(() => expect(screen.getByRole("tab", { name: nom })).toHaveAttribute("aria-selected", "true"));
    }
    expect(remonter).not.toHaveBeenCalled();
    expect(demandes()).toBe(avant);
    remonter.mockRestore();
  });

  it("le rapport imprimé montre les trois à la suite", async () => {
    await ouvrir(COMPLET, "/tableau-de-bord/rapport");
    for (const nom of ["À venir", "En cours", "Clos"]) expect(screen.getByRole("heading", { level: 2, name: nom })).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.getByTestId("clos-projets")).toBeInTheDocument();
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
