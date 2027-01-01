import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { aujourdhui } from "../../shared/dates";
import { violations } from "../../test/accessibilite";
import { DON } from "../../test/dons";
import { monter, nettoyer } from "../../test/monter";
import { ENTITES, COMPOSANTES, JALONS, listesProjets, PROJET } from "../../test/projets";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import type { Projet } from "./donnees";

afterEach(nettoyer);

const COMPTES = {
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true }),
  decideur: unCompte("decideur", { role: "decideur", centrale: true }),
  focal: unCompte("focal", { role: "point_focal" }),
  lecteur: unCompte("lecteur", { role: "lecteur" }),
};
type Qui = keyof typeof COMPTES;
type Reponses = Partial<Pick<FauxServeur, "listes" | "creations" | "modifications">>;

const ouvrir = (chemin: string, qui: Qui = "gestion", reponses: Reponses = {}) =>
  monter(chemin, { comptes: Object.values(COMPTES), connecteComme: qui, listes: listesProjets(), ...reponses });
const fiche = async (vue = "", qui: Qui = "gestion", projet: Projet = PROJET, reponses: Reponses = {}) => {
  const m = await ouvrir(`/projets/${projet.id}${vue && `?vue=${vue}`}`, qui, { listes: listesProjets(projet), ...reponses });
  await screen.findByRole("heading", { level: 1, name: projet.intitule });
  await waitFor(() => expect(screen.queryByText("Chargement en cours")).not.toBeInTheDocument());
  await waitFor(() => expect(screen.queryByRole("status", { name: "Chargement en cours" })).not.toBeInTheDocument());
  return m;
};
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");
const bouton = (name: string | RegExp) => screen.getByRole("button", { name });
const absent = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const champ = (nom: string) => within(screen.getByRole("form")).getByLabelText(nom, { selector: "input, select, textarea" });
const valider = () => userEvent.click(bouton("Enregistrer"));
const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");
const info = (nom: string) => net(screen.getAllByText(nom, { selector: "dt" })[0]!.nextElementSibling!.textContent);
const UUID = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4/) as string;

describe("la liste des projets", () => {
  it("montre ministère, étape, feu en toutes lettres, avancement et dépensé", async () => {
    await ouvrir("/projets");
    const ligne = await screen.findByTestId("ligne");
    const cellules = Object.fromEntries(within(ligne).getAllByRole("cell").map((c) => [c.getAttribute("data-label"), net(c.textContent)]));
    expect(cellules).toEqual({
      Code: "P-1",
      Intitulé: "Forages ruraux",
      "Ministère ou entité": "Ministère de l'Environnement",
      Étape: "Exécution",
      Situation: "Critique",
      Avancement: "35,0 %",
      "Dépensé (%)": "7,2 %",
      Fin: "31/12/2027",
      État: "Actif",
    });
  });

  it("ne confond pas « pas de financement » et « taux manquant », et n'écrit jamais 0 à la place", async () => {
    const sans = { ...PROJET, alloue: null, paye: null, taux_financier: null };
    await ouvrir("/projets", "gestion", {
      listes: listesProjets(PROJET, { "/projets": () => ({ corps: { total: 2, lignes: [sans, { ...sans, id: "p2", taux_manquant: true }] } }) }),
    });
    const [un, deux] = await screen.findAllByTestId("ligne");
    expect(un).toHaveTextContent("Pas de financement");
    expect(deux).toHaveTextContent("Taux de change manquant");
  });

  it.each(["decideur", "focal", "lecteur"] as const)("n'offre pas de créer à : %s", async (qui) => {
    await ouvrir("/projets", qui);
    await screen.findByTestId("ligne");
    absent("Nouveau projet");
  });

  it("crée un projet, puis ouvre sa fiche", async () => {
    const m = await ouvrir("/projets", "gestion", { creations: { "/projets": () => ({ statut: 201, corps: PROJET }) } });
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouveau projet"));
    await userEvent.type(champ("Code"), "P-2");
    await userEvent.type(champ("Intitulé"), "Écoles");
    await userEvent.click(champ("Ministère ou entité"));
    await userEvent.click(await screen.findByRole("option", { name: /SAN/ }));
    await userEvent.click(champ("Domaine"));
    await userEvent.click(await screen.findByRole("option", { name: /EAU/ }));
    await userEvent.type(champ("Responsable"), "Chef");
    await userEvent.type(champ("Début"), "2026-01-01");
    await userEvent.type(champ("Fin"), "2027-01-01");
    await userEvent.type(champ("Description"), "Une ligne{Enter}Une autre");
    expect(ecrits(m)).toHaveLength(0); // Entrée passe à la ligne, elle n'envoie pas
    await valider();
    await screen.findByRole("heading", { level: 1, name: PROJET.intitule });
    expect(ecrits(m)[0]?.corps).toEqual({
      id: UUID,
      code: "P-2",
      intitule: "Écoles",
      entite_id: ENTITES[1]!.id,
      domaine_id: PROJET.domaine_id,
      responsable: "Chef",
      date_debut: "2026-01-01",
      date_fin: "2027-01-01",
      etape: "identification",
      description: "Une ligne\nUne autre",
    });
  });
});

describe("le tableau dynamique de l'écran Projets", () => {
  it("offre les colonnes au choix et le regroupement par ministère ou étape", async () => {
    const m = await ouvrir("/projets");
    await screen.findByTestId("ligne");
    // Les colonnes : un menu à cocher, mémorisé par liste.
    await userEvent.click(screen.getByText("Colonnes", { selector: "summary" }));
    expect(screen.getByRole("checkbox", { name: "Intitulé" })).toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "Intitulé" }));
    await waitFor(() => expect(screen.queryByRole("columnheader", { name: "Intitulé" })).not.toBeInTheDocument());
    // Le regroupement : par ministère (ou par étape), chaque groupe dépliable.
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Regrouper par" }), "Ministère ou entité");
    await waitFor(() => expect(m.rendu.container.querySelectorAll(".liste__groupe")).toHaveLength(1));
    expect(net(m.rendu.container.querySelector(".liste__groupe-resume")!.textContent)).toBe("Ministère de l'Environnement 1 ligne");
  });
});

describe("la frise", () => {
  it("s'ouvre par l'onglet, garde la recherche, et dit en texte ce que le dessin montre", async () => {
    const m = await ouvrir("/projets?q=eau");
    await screen.findByTestId("ligne");
    await userEvent.click(screen.getByRole("tab", { name: "Gantt" }));
    const rang = await screen.findByTestId("rang");
    expect(m.routeur.state.location.search).toMatchObject({ vue: "frise", q: "eau" });
    expect(m.serveur.appels.at(-1)?.url).toBe("/api/projets?jalons=1&page=1&q=eau");
    expect(net(rang.textContent)).toContain("01/01/2024 – 31/12/2027");
    expect(net(rang.textContent)).toContain("Jalons : 1 fait, 1 en retard, 1 à venir");
    expect(rang.querySelectorAll(".frise__jalon")).toHaveLength(3);
    expect(within(rang).getByRole("link", { name: "P-1 — Forages ruraux" })).toBeInTheDocument();
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

describe("le kanban", () => {
  it("range les projets en colonnes par étape, et chaque carte mène à la fiche", async () => {
    const m = await ouvrir("/projets?vue=kanban");
    const carte = await screen.findByTestId("carte");
    expect(within(carte).getByRole("link", { name: "P-1 — Forages ruraux" })).toHaveAttribute("href", `/projets/${PROJET.id}`);
    expect(net(carte.textContent)).toContain("Ministère de l'Environnement");
    expect(net(carte.textContent)).toContain("Critique");
    expect(net(carte.textContent)).toContain("35,0 %");
    expect(screen.getAllByRole("heading", { level: 2 }).map((titre) => net(titre.textContent))).toEqual([
      "Identification 0",
      "Financement 0",
      "Passation des marchés 0",
      "Exécution 1",
      "Réception 0",
      "Clôture 0",
    ]);
    expect(screen.getAllByText("Aucun projet à cette étape.")).toHaveLength(5);
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

describe("les composantes", () => {
  const chemin = `/projets/${PROJET.id}/composantes`;

  it("montrent ce qui reste à programmer, l'avancement et la dépense de chacune", async () => {
    const m = await fiche("composantes", "focal", { ...PROJET, activites_sans_composante: 2 });
    const [travaux] = await screen.findAllByTestId("ligne");
    const cellules = [...travaux!.querySelectorAll("td")].map((c) => net(c.textContent));
    expect(cellules).toEqual(["1. Infrastructures (DON-1)", "500,00USD", "400,00USD", "100,00USD", "1 sur 3", "32,0 %", "8,0 %"]);
    expect(screen.getByText(/planifiées sans composante : 2/)).toBeInTheDocument();
    absent("Ajouter une composante");
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("se modifient par la gestion centrale, dans la devise du don", async () => {
    const m = await fiche("composantes", "gestion", PROJET, {
      modifications: { "/composantes/c-travaux": (corps) => ({ corps: { ...COMPOSANTES[0], ...corps } }) },
    });
    expect(bouton("Ajouter une composante")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Modifier la composante : Infrastructures" }));
    const montant = champ("Montant (USD)");
    await userEvent.clear(montant);
    await userEvent.type(montant, "450");
    await valider();
    expect(await screen.findByText("Composante « Infrastructures » modifiée.")).toBeInTheDocument();
    expect(ecrits(m)[0]).toMatchObject({ methode: "PATCH", url: "/api/composantes/c-travaux", corps: { montant: "450" } });
    expect(m.serveur.appels.some((a) => a.url.startsWith(`/api${chemin}`))).toBe(true);
  });
});

describe("la fiche d'un projet", () => {
  it("donne étape, barres, argent en devise de référence, raisons, échéance et difficultés validées", async () => {
    await fiche();
    expect(info("Étape")).toBe("Exécution (4 sur 6)");
    expect(info("Avancement")).toBe("35,0 %");
    expect(screen.getByText("Activités terminées : 1 sur 4 planifiées")).toBeInTheDocument();
    expect(info("Dépensé (%)")).toBe("7,2 %");
    expect(info("Dépense attendue (somme des activités)")).toBe("9,5 %");
    expect(info("Convention programmée")).toBe("70,0 %");
    await waitFor(() => expect(info("Réparti")).toBe("124 404 700DJF"));
    expect(screen.getByText(/Livraison » en retard de 900 jours/)).toBeInTheDocument();
    expect(info("Prochaine échéance")).toBe("Livraison, prévu le 30/06/2024 En retard");
    expect(info("Difficultés (T2 2026)")).toBe("Pluies"); // le rapport soumis ne compte pas encore
  });

  it("sans jalon à venir, l'échéance est la fin du projet", async () => {
    await fiche("", "focal", PROJET, { listes: listesProjets(PROJET, { [`/projets/${PROJET.id}/jalons`]: () => ({ corps: [JALONS[0]] }) }) });
    await waitFor(() => expect(info("Prochaine échéance")).toBe("Fin du projet, le 31/12/2027"));
  });

  it("un taux manquant se dit, sans inventer un total", async () => {
    await fiche("", "gestion", { ...PROJET, alloue: null, paye: null, taux_financier: null, taux_manquant: true });
    expect(info("Réparti")).toBe("Taux de change manquant");
    expect(screen.getByText(/devise sans taux de change/)).toBeInTheDocument();
  });

  it("n'offre que les gestes permis dans l'état du projet, à la gestion centrale seulement", async () => {
    const tous = ["Modifier", "Changer de ministère", "Suspendre", "Reprendre", "Clore", "Annuler le projet"];
    const attendus: [Projet["statut"], Qui, string[]][] = [
      ["actif", "gestion", ["Modifier", "Changer de ministère", "Suspendre", "Clore", "Annuler le projet"]],
      ["suspendu", "gestion", ["Modifier", "Changer de ministère", "Reprendre", "Clore", "Annuler le projet"]],
      ["clos", "gestion", []],
      ["annule", "gestion", []],
      ["actif", "decideur", []],
      ["actif", "focal", []],
    ];
    for (const [statut, qui, gestes] of attendus) {
      const m = await fiche("", qui, { ...PROJET, statut });
      expect(tous.filter((name) => screen.queryByRole("button", { name }))).toEqual(gestes);
      m.rendu.unmount();
      nettoyer();
    }
  });

  it("clore demande confirmation ; un refus du serveur se lit", async () => {
    const m = await fiche("", "gestion", PROJET, {
      modifications: { [`/projets/${PROJET.id}`]: () => ({ statut: 422, corps: { code: "DECAISSEMENTS_EN_COURS", message: "Des décaissements sont encore en cours." } }) },
    });
    await userEvent.click(bouton("Clore"));
    const question = screen.getByRole("alertdialog", { name: "Clore ce projet ?" });
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.click(within(question).getByRole("button", { name: "Clore" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Des décaissements sont encore en cours.");
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ statut: "clos" }]);
  });

  it("se modifie, sans jamais envoyer le ministère", async () => {
    const m = await fiche("", "gestion", PROJET, { modifications: { [`/projets/${PROJET.id}`]: () => ({ corps: PROJET }) } });
    await userEvent.click(bouton("Modifier"));
    await userEvent.clear(champ("Description"));
    await valider();
    expect(await screen.findByText("Projet modifié.")).toBeInTheDocument();
    expect(ecrits(m)[0]?.corps).toMatchObject({ domaine_id: PROJET.domaine_id, etape: "execution", description: "" });
    expect(ecrits(m)[0]?.corps).not.toHaveProperty("entite_id");
  });

  it("changer de ministère : le serveur nomme les deux, rien ne part avant l'accord", async () => {
    const m = await fiche("", "gestion", PROJET, {
      modifications: {
        [`/projets/${PROJET.id}`]: (c) =>
          c.confirmer
            ? { corps: PROJET }
            : { statut: 422, corps: { code: "CONFIRMATION_REQUISE", champ: "entite_id", message: "Le projet passera de Ministère de l'Environnement à Ministère de la Santé. Confirmez." } },
      },
    });
    await userEvent.click(bouton("Changer de ministère"));
    await userEvent.click(champ("Nouveau ministère ou entité"));
    await userEvent.click(await screen.findByRole("option", { name: /SAN/ }));
    await valider();
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("de Ministère de l'Environnement à Ministère de la Santé");
    expect(within(question).getByRole("button", { name: "Non, revenir" })).toHaveFocus();
    await userEvent.click(within(question).getByRole("button", { name: "Changer le ministère" }));
    expect(await screen.findByText("Le projet a changé de ministère.")).toBeInTheDocument();
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ entite_id: ENTITES[1]!.id }, { entite_id: ENTITES[1]!.id, confirmer: true }]);
  });

  it.each(["financements", "jalons", "mises_a_jour", "documents"])("sans violation d'accessibilité : %s", async (vue) => {
    const m = await fiche(vue, vue === "jalons" ? "focal" : "gestion");
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

describe("la répartition des dons", () => {
  const chemin = `/projets/${PROJET.id}/allocations`;

  it("propose les dons actifs avec ce qui leur reste, et envoie un montant exact", async () => {
    const m = await fiche("", "gestion", PROJET, { creations: { [chemin]: () => ({ statut: 201, corps: { don_code: "DON-1" } }) } });
    await userEvent.click(bouton("Répartir un don"));
    await userEvent.click(champ("Don"));
    const option = await screen.findByRole("option", { name: /DON-1/ });
    expect(net(option.textContent)).toContain("Eau potable (reste 300,00 USD)");
    expect(m.serveur.appels.some((a) => a.url === "/api/dons?actif=1")).toBe(true);
    await userEvent.click(option);
    await userEvent.type(champ("Montant réparti"), "250,5");
    await valider();
    expect(await screen.findByText("Part du don DON-1 enregistrée.")).toBeInTheDocument();
    expect(ecrits(m)[0]?.corps).toEqual({ id: UUID, don_id: DON.id, montant_alloue: "250.5", avis_ptba: false });
  });

  it("un dépassement du don est refusé avec son motif, la saisie reste", async () => {
    await fiche("", "gestion", PROJET, {
      modifications: { "/allocations/a1": () => ({ statut: 422, corps: { code: "DON_DEPASSE", message: "La répartition dépasse le montant du don." } }) },
    });
    await userEvent.click(await screen.findByRole("button", { name: "Modifier la part : DON-1" }));
    expect(champ("Montant réparti (USD)")).toHaveValue("700");
    await userEvent.clear(champ("Montant réparti (USD)"));
    await userEvent.type(champ("Montant réparti (USD)"), "9000");
    await valider();
    expect(await screen.findByRole("alert")).toHaveTextContent("dépasse le montant du don");
    expect(champ("Montant réparti (USD)")).toHaveValue("9000");
  });

  it("0 part comme 0, et une part retirée le dit", async () => {
    const m = await fiche("", "gestion", PROJET, { modifications: { "/allocations/a1": () => ({ corps: {} }) } });
    expect(await screen.findByText("Retiré")).toBeInTheDocument();
    await userEvent.click(bouton("Modifier la part : DON-1"));
    await userEvent.clear(champ("Montant réparti (USD)"));
    await userEvent.type(champ("Montant réparti (USD)"), "0");
    await valider();
    await screen.findByText("Part du don DON-1 modifiée.");
    expect(ecrits(m)[0]?.corps).toEqual({ montant_alloue: "0", avis_ptba: false });
  });

  it("un projet clos ne reçoit plus de don ; un ministère lit seulement", async () => {
    const m = await fiche("", "gestion", { ...PROJET, statut: "clos" });
    absent("Répartir un don");
    m.rendu.unmount();
    nettoyer();
    await fiche("", "focal");
    await screen.findByRole("table");
    absent("Répartir un don");
    absent(/Modifier la part/);
  });
});

describe("les jalons", () => {
  it("se saisissent par le ministère qui mène le projet, pas par la centrale ni un lecteur", async () => {
    for (const qui of ["gestion", "lecteur"] as const) {
      const m = await fiche("jalons", qui);
      await screen.findByRole("table");
      absent("Nouveau jalon");
      absent(/Marquer fait/);
      m.rendu.unmount();
      nettoyer();
    }
    await fiche("jalons", "focal", { ...PROJET, statut: "clos" });
    await screen.findByRole("table");
    absent("Nouveau jalon");
  });

  it("la gestion centrale saisit ceux d'un projet qu'elle mène elle-même", async () => {
    await fiche("jalons", "gestion", { ...PROJET, entite_id: "e-centrale" });
    expect(bouton("Nouveau jalon")).toBeInTheDocument();
  });

  it("s'ajoute à l'étape du projet, se marque fait à la date du jour, et se corrige", async () => {
    const m = await fiche("jalons", "focal", PROJET, {
      creations: { [`/projets/${PROJET.id}/jalons`]: () => ({ statut: 201, corps: {} }) },
      modifications: { "/jalons/j2": () => ({ corps: {} }), "/jalons/j1": () => ({ corps: {} }) },
    });
    await screen.findByRole("table");
    await userEvent.click(bouton("Nouveau jalon"));
    expect(champ("Étape")).toHaveValue("execution");
    await userEvent.type(champ("Jalon"), "Essais");
    await userEvent.type(champ("Date prévue"), "2027-05-01");
    await valider();
    await screen.findByText("Jalon ajouté.");
    await userEvent.click(bouton("Marquer fait : Livraison"));
    await valider();
    await screen.findByText("Jalon marqué fait.");
    absent("Marquer fait : Étude");
    await userEvent.click(bouton("Modifier : Étude"));
    await userEvent.clear(champ("Fait le"));
    await valider();
    await screen.findByText("Jalon modifié.");
    expect(ecrits(m).map((a) => a.corps)).toEqual([
      { id: UUID, intitule: "Essais", etape: "execution", date_prevue: "2027-05-01" },
      { date_reelle: aujourdhui() },
      { intitule: "Étude", etape: "passation", date_prevue: "2024-03-01", date_reelle: null },
    ]);
  });
});

describe("les documents d'un projet", () => {
  it("le ministère joint une preuve au projet, pas au don ; la centrale lit", async () => {
    const m = await fiche("documents", "focal", PROJET, { creations: { "/documents": () => ({ statut: 201, corps: {} }) } });
    await userEvent.click(bouton("Joindre un document"));
    expect(within(champ("Type")).queryByRole("option", { name: "Convention" })).not.toBeInTheDocument();
    await userEvent.upload(champ("Fichier"), new File(["%PDF-1.4"], "pv.pdf", { type: "application/pdf" }));
    await userEvent.click(bouton("Joindre"));
    await screen.findByText("Document joint.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ id: UUID, type: "preuve", projet_id: PROJET.id });
    expect(m.serveur.appels.some((a) => a.url.startsWith(`/api/documents?dossier_projet=${PROJET.id}&`))).toBe(true);
    m.rendu.unmount();
    nettoyer();
    await fiche("documents", "gestion");
    absent("Joindre un document");
  });

  it("dit la famille de chaque pièce ; un point focal ne propose pas de convention de partenariat", async () => {
    const pieces = [{ id: "d1", famille: "dao", type: "dao", nom: "dao.pdf", taille: 2000 }];
    await fiche("documents", "focal", PROJET, { listes: { ...listesProjets(), "/documents": () => ({ corps: { lignes: pieces, total: 1 } }) } });
    expect(await screen.findByRole("cell", { name: "Appel d'offres (DAO)" })).toBeInTheDocument();
    await userEvent.click(bouton("Joindre un document"));
    expect(within(champ("Type")).getByRole("option", { name: "Termes de référence (TDR)" })).toBeInTheDocument();
    expect(within(champ("Type")).queryByRole("option", { name: "Convention avec un partenaire" })).not.toBeInTheDocument();
  });
});

describe("les résultats du projet", () => {
  const INDICATEUR = {
    id: "ind-1",
    projet_id: PROJET.id,
    composante_id: null,
    numero: 1,
    intitule: "Taux d'accès à l'eau",
    unite: "%",
    depart: "12.00",
    cible: "75.00",
    cible_le: "2026-01-01",
    mesure: "40.00",
    annee_mesure: 2026,
    trimestre_mesure: 2,
  };
  const listes = () =>
    listesProjets(PROJET, { "/indicateurs": () => ({ corps: { lignes: [INDICATEUR], total: 1 } }) });

  it("montre le départ, la cible en vigueur et la dernière mesure validée", async () => {
    await fiche("resultats", "gestion", PROJET, { listes: listes() });
    const ligne = await screen.findByTestId("ligne");
    for (const texte of ["Taux d'accès à l'eau", "12.00 %", "75.00 %", "40.00 %"]) {
      expect(ligne).toHaveTextContent(texte);
    }
  });

  it("ajoute un indicateur, puis révise sa cible par une ligne datée", async () => {
    const m = await fiche("resultats", "gestion", PROJET, {
      listes: listes(),
      creations: {
        "/indicateurs": () => ({ statut: 201, corps: INDICATEUR }),
        [`/indicateurs/${INDICATEUR.id}/cibles`]: () => ({ statut: 201, corps: INDICATEUR }),
      },
    });
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouvel indicateur"));
    await userEvent.type(champ("Indicateur"), "Nombre de forages");
    await userEvent.type(champ("Départ"), "3");
    await valider();
    await waitFor(() => expect(ecrits(m).some((a) => a.url === "/api/indicateurs")).toBe(true));
    expect(ecrits(m).find((a) => a.url === "/api/indicateurs")?.corps).toMatchObject({
      projet_id: PROJET.id,
      intitule: "Nombre de forages",
      depart: "3",
    });
    await userEvent.click(bouton(/Réviser la cible/));
    await userEvent.type(champ("Date d'effet"), "2026-06-01");
    await userEvent.type(champ("Cible"), "80");
    await valider();
    await waitFor(() => expect(ecrits(m).some((a) => a.url === `/api/indicateurs/${INDICATEUR.id}/cibles`)).toBe(true));
    expect(ecrits(m).find((a) => a.url === `/api/indicateurs/${INDICATEUR.id}/cibles`)?.corps).toMatchObject({
      date_effet: "2026-06-01",
      valeur: "80",
    });
  });

  it("un lecteur lit les résultats sans pouvoir les modifier", async () => {
    await fiche("resultats", "lecteur", PROJET, { listes: listes() });
    await screen.findByTestId("ligne");
    absent("Nouvel indicateur");
    absent(/Réviser la cible/);
  });
});

describe("l'historique d'un projet", () => {
  it("dit qui a fait quoi, quand, et ce qui a changé", async () => {
    const m = await fiche("historique");
    const lignes = await screen.findAllByTestId("ligne-historique");
    expect(lignes[0]).toHaveTextContent("Modification · Projet · P-1");
    expect(lignes[0]).toHaveTextContent("Gestion");
    expect(lignes[0]).toHaveTextContent("Intitulé : Forages → Forages ruraux");
    expect(lignes[1]).toHaveTextContent("Création · Jalon · Signature");
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});

