import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { adresse, listesTrimestre, SOUMISE, VIERGE } from "../../test/misesAJour";
import { monter, nettoyer } from "../../test/monter";
import { listesProjets, PROJET } from "../../test/projets";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import type { PageTrimestre } from "./donnees";
import { trimestrePropose, trimestresCommences } from "./donnees";

afterEach(nettoyer);

const COMPTES = {
  gestion: unCompte("gestion", { role: "gestionnaire", centrale: true, entite_id: "e-centrale" }),
  decideur: unCompte("decideur", { role: "decideur", centrale: true, entite_id: "e-centrale" }),
  focal: unCompte("focal", { role: "point_focal" }),
  lecteur: unCompte("lecteur", { role: "lecteur" }),
};
type Qui = keyof typeof COMPTES;
type Reponses = Partial<Pick<FauxServeur, "listes" | "creations" | "modifications">>;

/** `page` peut changer entre deux lectures, comme au serveur. */
const ouvrir = async (page: PageTrimestre | (() => PageTrimestre), qui: Qui = "focal", reponses: Reponses = {}) => {
  const lire = typeof page === "function" ? page : () => page;
  const m = await monter(adresse(lire()), { comptes: Object.values(COMPTES), connecteComme: qui, ...reponses, listes: listesTrimestre(lire, reponses.listes) });
  await screen.findByText("Projet", { selector: "dt" });
  return m;
};
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");
const bouton = (name: string | RegExp) => screen.getByRole("button", { name });
const net = (texte: string | null | undefined) => (texte ?? "").replace(/\s/g, " ");
const taper = async (etiquette: string, texte: string) => {
  const champ = screen.getByLabelText(etiquette);
  await userEvent.clear(champ);
  if (texte) await userEvent.type(champ, texte);
};
const accord = async () => userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Envoyer pour validation" }));

describe("les indicateurs de résultats", () => {
  const INDICATEUR = VIERGE.indicateurs[0]!;
  const page = (valeur: string | null): PageTrimestre => ({
    ...VIERGE,
    indicateurs: [{ ...INDICATEUR, valeur }],
  });

  it("se mesurent dans le formulaire du trimestre et partent avec lui", async () => {
    const modifications: FauxServeur["modifications"] = {};
    const m = await ouvrir(page(null), "focal", {
      creations: {
        "/rapports": (corps) => {
          modifications[`/rapports/${String(corps.id)}`] = () => ({ corps: CALCULEE });
          return { statut: 201, corps: CALCULEE };
        },
      },
      modifications,
    });
    expect(screen.getByText("Départ 12.00 · cible 75.00 · dernière mesure validée 40.00")).toBeInTheDocument();
    await taper("1. Taux d'accès à l'eau (%)", "55");
    await userEvent.dblClick(bouton("Enregistrer le brouillon"));
    await screen.findByText("Brouillon enregistré.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ indicateurs: [{ indicateur_id: "i1", valeur: "55" }] });
  });

  it("refuse une valeur qui n'est pas un nombre", async () => {
    const m = await ouvrir(page(null), "focal");
    await taper("1. Taux d'accès à l'eau (%)", "beaucoup");
    await userEvent.dblClick(bouton("Enregistrer le brouillon"));
    expect(await screen.findByText("Un nombre, avec deux décimales au plus.")).toBeInTheDocument();
    expect(ecrits(m)).toEqual([]);
  });

  it("la lecture d'une mise à jour envoyée montre la mesure de chaque indicateur", async () => {
    await ouvrir({ ...SOUMISE, indicateurs: [{ ...INDICATEUR, valeur: "55.00" }] }, "focal");
    const ligne = await screen.findByTestId("indicateur");
    expect(ligne).toHaveTextContent("Taux d'accès à l'eau");
    expect(ligne).toHaveTextContent("55.00 %");
    expect(ligne).toHaveTextContent("Départ 12.00 · cible 75.00 · dernière mesure validée 40.00");
  });
});

describe("les trimestres à remplir", () => {
  it("vont du début du projet au trimestre en cours, sans dépasser sa fin", () => {
    expect(trimestresCommences("2025-11-15", "2027-12-31", "2026-04-01")).toEqual([
      { annee: 2026, trimestre: 2 },
      { annee: 2026, trimestre: 1 },
      { annee: 2025, trimestre: 4 },
    ]);
    expect(trimestresCommences("2025-01-01", "2025-06-30", "2026-04-01")[0]).toEqual({ annee: 2025, trimestre: 2 });
    expect(trimestresCommences("2027-01-01", "2027-12-31", "2026-04-01")).toEqual([]);
  });

  it("propose le dernier trimestre fini, avant celui en cours", () => {
    const manquants = trimestresCommences("2025-01-01", "2027-12-31", "2026-01-01");
    expect(trimestrePropose(manquants, "2026-01-01")).toEqual({ annee: 2025, trimestre: 4 });
    expect(trimestrePropose(manquants.slice(0, 1), "2026-01-01")).toEqual({ annee: 2026, trimestre: 1 });
    expect(trimestrePropose([], "2026-01-01")).toBeUndefined();
  });

  it("l'onglet du projet ouvre le trimestre choisi, sans proposer ceux déjà enregistrés", async () => {
    const projet = { ...PROJET, date_debut: "2025-10-01", date_fin: "2026-09-30" };
    const m = await monter(`/projets/${PROJET.id}?vue=mises_a_jour`, {
      comptes: Object.values(COMPTES), connecteComme: "focal", listes: { ...listesProjets(projet), "/rapports/modele": () => ({ corps: VIERGE }) },
    });
    const choix = await screen.findByLabelText("Trimestre à remplir");
    expect(within(choix).queryByRole("option", { name: "T2 2026" })).not.toBeInTheDocument();
    expect(within(choix).queryByRole("option", { name: "T3 2026" })).not.toBeInTheDocument();
    await userEvent.selectOptions(choix, "T4 2025");
    await userEvent.click(bouton("Remplir"));
    await waitFor(() => expect(m.routeur.state.location.search).toMatchObject({ annee: 2025, trimestre: 4 }));
    expect(ecrits(m)).toHaveLength(0); // ouvrir ne crée rien
  });

  it("seul le ministère qui mène un projet ouvert remplit", async () => {
    for (const [qui, projet] of [["lecteur", PROJET], ["gestion", PROJET], ["focal", { ...PROJET, statut: "clos" as const }]] as const) {
      const m = await monter(`/projets/${PROJET.id}?vue=mises_a_jour`, { comptes: Object.values(COMPTES), connecteComme: qui, listes: listesProjets(projet) });
      expect(await screen.findByRole("link", { name: "T3 2026" })).toHaveAttribute("href", expect.stringContaining("mise-a-jour?annee=2026&trimestre=3"));
      expect(screen.queryByRole("button", { name: "Remplir" })).not.toBeInTheDocument();
      m.rendu.unmount();
      nettoyer();
    }
  });
});

describe("la liste de tous les projets", () => {
  it("met devant ce qui attend et ouvre la page du trimestre", async () => {
    const ligne = { ...SOUMISE, id: "r-3" };
    const m = await monter("/projets?vue=mises_a_jour", {
      comptes: Object.values(COMPTES), connecteComme: "gestion", listes: listesTrimestre(() => SOUMISE, { "/rapports": () => ({ corps: { lignes: [ligne], total: 1 } }) }),
    });
    const lue = await screen.findByTestId("ligne");
    expect(m.serveur.appels.at(-1)?.url).toBe("/api/rapports?tri=attente&page=1");
    expect(net(lue.textContent)).toContain("T3 2026");
    expect(net(lue.textContent)).toContain("Soumise");
    expect(await violations(m.rendu.container)).toEqual([]);
    await userEvent.click(within(lue).getByRole("link"));
    await screen.findByRole("heading", { level: 1, name: "Mise à jour du trimestre 3 de 2026" });
    expect(await screen.findByRole("button", { name: "Valider" })).toBeInTheDocument();
  });
});

/** Le serveur recalcule l'avancement à chaque enregistrement. */
const CALCULEE = { avancement_global: "42.50" };

describe("remplir un trimestre", () => {
  it("part des derniers pourcentages validés et enregistre tout en un envoi", async () => {
    const modifications: FauxServeur["modifications"] = {};
    const m = await ouvrir(VIERGE, "focal", {
      creations: {
        "/rapports": (corps) => {
          modifications[`/rapports/${String(corps.id)}`] = () => ({ corps: CALCULEE });
          return { statut: 201, corps: CALCULEE };
        },
      },
      modifications,
    });
    const global = () => net(screen.getByText("Avancement global").nextElementSibling?.textContent);
    expect(global()).toMatch(/^35,0 %/);
    expect(screen.queryByRole("textbox", { name: /Avancement global/ })).not.toBeInTheDocument(); // il se calcule
    expect(screen.getByLabelText("Réalisé (%) : 1. Forer")).toHaveValue("40");
    expect(await violations(m.rendu.container)).toEqual([]);
    await taper("Réalisé (%) : 2. Former", "10");
    await taper("Réalisations", "Dix forages");
    await userEvent.dblClick(bouton("Enregistrer le brouillon"));
    expect(await screen.findByText("Brouillon enregistré.")).toBeInTheDocument();
    expect(global()).toMatch(/^42,5 %/);
    const [creation] = ecrits(m);
    expect(creation?.corps).not.toHaveProperty("avancement_global");
    expect(creation).toMatchObject({
      methode: "POST",
      corps: {
        projet_id: PROJET.id, annee: 2026, trimestre: 3, realisations: "Dix forages", difficultes: "",
        activites: [
          { cle_activite: "c1", realise: "40", commentaire: "" },
          { cle_activite: "c2", realise: "10", commentaire: "" },
        ],
      },
    });
    expect(ecrits(m).filter((a) => a.methode === "POST")).toHaveLength(1);
    await taper("Difficultés", "Pluies"); // retoucher efface le compte rendu
    expect(screen.queryByText("Brouillon enregistré.")).not.toBeInTheDocument();
  });

  it("enregistré une fois, il se modifie : jamais deux mises à jour pour un trimestre", async () => {
    let id = "";
    const modifications: FauxServeur["modifications"] = {};
    const m = await ouvrir(VIERGE, "focal", {
      creations: {
        "/rapports": (corps) => {
          id = String(corps.id);
          modifications[`/rapports/${id}`] = () => ({ corps: CALCULEE });
          return { statut: 201, corps: CALCULEE };
        },
      },
      modifications,
    });
    await userEvent.click(bouton("Enregistrer le brouillon"));
    await screen.findByText("Brouillon enregistré.");
    await taper("Réalisations", "Suite");
    await userEvent.click(bouton("Enregistrer le brouillon"));
    await screen.findByText("Brouillon enregistré.");
    expect(ecrits(m).map((a) => `${a.methode} ${a.url}`)).toEqual(["POST /api/rapports", `PATCH /api/rapports/${id}`]);
  });

  it("refuse un pourcentage hors de 0 à 100 et porte le curseur dessus", async () => {
    const m = await ouvrir(VIERGE);
    for (const faux of ["101", "-1", "12,345", "abc", ""]) {
      await taper("Réalisé (%) : 1. Forer", faux);
      await userEvent.click(bouton("Enregistrer le brouillon"));
      expect(screen.getByRole("alert")).toHaveTextContent("Un nombre de 0 à 100");
      expect(screen.getByLabelText("Réalisé (%) : 1. Forer")).toHaveFocus();
    }
    expect(ecrits(m)).toHaveLength(0);
  });

  it("une activité qui a une quantité prévue se saisit en quantité", async () => {
    const forages = { ...VIERGE.activites[0]!, unite: "forages", quantite_prevue: "20.00", quantite: "8.00", quantite_avant: "8.00" };
    const m = await ouvrir({ ...VIERGE, activites: [forages, VIERGE.activites[1]!] }, "focal", { creations: { "/rapports": () => ({ statut: 201, corps: CALCULEE }) } });
    const champ = "Quantité réalisée à ce jour : 1. Forer";
    expect(screen.getByLabelText(champ)).toHaveValue("8");
    expect(screen.getByLabelText(champ)).toHaveAccessibleDescription("sur 20 forages");
    expect(await violations(m.rendu.container)).toEqual([]);
    await taper(champ, "6");
    await userEvent.click(bouton("Enregistrer le brouillon"));
    expect(screen.getByRole("alert")).toHaveTextContent("Expliquez pourquoi cette quantité baisse.");
    await taper(champ, "");
    await userEvent.click(bouton("Enregistrer le brouillon"));
    expect(screen.getByRole("alert")).toHaveTextContent("Un nombre positif ou nul");
    await taper(champ, "12");
    await userEvent.click(bouton("Enregistrer le brouillon"));
    await screen.findByText("Brouillon enregistré.");
    expect(ecrits(m)[0]?.corps).toMatchObject({
      activites: [{ cle_activite: "c1", quantite: "12", commentaire: "" }, { cle_activite: "c2", realise: "0", commentaire: "" }],
    });
  });

  it("une baisse d'activité demande un commentaire avant tout envoi", async () => {
    const m = await ouvrir({ ...VIERGE, id: "r-3", statut: "brouillon" }, "focal", { modifications: { "/rapports/r-3": () => ({ corps: CALCULEE }) } });
    await taper("Réalisé (%) : 1. Forer", "30");
    expect(screen.getByText("En baisse : un commentaire est demandé.")).toBeInTheDocument();
    await userEvent.click(bouton("Enregistrer le brouillon"));
    expect(screen.getByRole("alert")).toHaveTextContent("Expliquez pourquoi ce pourcentage baisse.");
    expect(ecrits(m)).toHaveLength(0);
    await taper("Commentaire : 1. Forer", "Un forage à refaire");
    await userEvent.click(bouton("Enregistrer le brouillon"));
    await screen.findByText("Brouillon enregistré.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ activites: [{ realise: "30", commentaire: "Un forage à refaire" }, {}] });
  });

  it("s'envoie après confirmation, puis se lit sans plus se changer", async () => {
    let page: PageTrimestre = { ...VIERGE, id: "r-3", statut: "brouillon" };
    const m = await ouvrir(() => page, "focal", {
      modifications: { "/rapports/r-3": () => ({ corps: CALCULEE }) },
      creations: {
        "/rapports/r-3/soumission": () => {
          page = SOUMISE;
          return { corps: {} };
        },
      },
    });
    await userEvent.click(bouton("Envoyer pour validation"));
    expect(ecrits(m)).toHaveLength(0);
    await accord();
    const message = await screen.findByText(/^Mise à jour envoyée\./);
    await waitFor(() => expect(screen.queryByLabelText("Réalisations")).not.toBeInTheDocument());
    expect(document.activeElement).toContainElement(message);
    expect(ecrits(m).map((a) => a.url)).toEqual(["/api/rapports/r-3", "/api/rapports/r-3/soumission"]);
  });

  it("un refus à l'envoi garde la saisie et se lit", async () => {
    await ouvrir({ ...VIERGE, id: "r-3", statut: "brouillon" }, "focal", {
      modifications: { "/rapports/r-3": () => ({ corps: CALCULEE }) },
      creations: { "/rapports/r-3/soumission": () => ({ statut: 422, corps: { code: "BAISSE_A_EXPLIQUER", champ: "activites", message: "Un pourcentage qui baisse demande un commentaire." } }) },
    });
    await taper("Réalisations", "Dix forages");
    await userEvent.click(bouton("Envoyer pour validation"));
    await accord();
    expect(await screen.findByText("Un pourcentage qui baisse demande un commentaire.")).toBeInTheDocument();
    expect(screen.getByLabelText("Réalisations")).toHaveValue("Dix forages");
  });

  it("commencée par un collègue entre-temps, elle ne s'écrase pas", async () => {
    await ouvrir(VIERGE, "focal", { creations: { "/rapports": () => ({ statut: 409, corps: { code: "DEJA_EXISTANT", message: "Existe déjà.", champ: null } }) } });
    await userEvent.click(bouton("Enregistrer le brouillon"));
    expect(await screen.findByText(/Une mise à jour existe déjà pour ce trimestre/)).toBeInTheDocument();
  });

  it("revenue à la page, on repart du serveur et non d'une copie", async () => {
    let page: PageTrimestre = { ...VIERGE, id: "r-3", statut: "brouillon", realisations: "Ancien" };
    const m = await ouvrir(() => page);
    await userEvent.click(screen.getByRole("link", { name: "P-1" }));
    await screen.findByRole("link", { name: "T3 2026" });
    page = { ...page, realisations: "Nouveau" };
    m.routeur.history.back();
    expect(await screen.findByLabelText("Réalisations")).toHaveValue("Nouveau");
  });

  it("rejetée, elle montre le motif et se corrige ; sans PTBA approuvé, elle le dit", async () => {
    await ouvrir({ ...SOUMISE, statut: "rejete", motif: "Chiffres à revoir", ptba_approuve: false, activites: [] });
    expect(screen.getByText(/Motif : « Chiffres à revoir »\. Corrigez-la/)).toBeInTheDocument();
    expect(screen.queryByText(/pourcentages proposés/)).not.toBeInTheDocument(); // ce sont les siens
    expect(screen.getByLabelText("Réalisations")).toHaveValue("Huit forages");
    expect(screen.getByText(/n'a pas de PTBA approuvé pour 2026/)).toBeInTheDocument();
  });

  it("personne d'autre ne remplit", async () => {
    const { rendu } = await ouvrir(VIERGE, "lecteur");
    expect(screen.getByText(/n'est pas encore remplie/)).toBeInTheDocument();
    rendu.unmount();
    nettoyer();
    await ouvrir({ ...VIERGE, projet_statut: "clos" });
    expect(screen.queryByRole("button", { name: "Enregistrer le brouillon" })).not.toBeInTheDocument();
  });
});

describe("valider un trimestre", () => {
  it("montre avant et après, l'écart en mots et le commentaire", async () => {
    const m = await ouvrir(SOUMISE, "gestion");
    const lignes = (await screen.findAllByTestId("ligne")).map((l) => [...l.querySelectorAll("td")].map((c) => net(c.textContent)));
    expect(lignes).toEqual([
      ["Avancement global", "35,0 %", "50,0 %", "En hausse", ""],
      ["1. Forer", "40,0 %", "30,0 %", "En baisse", "Un forage à refaire"],
      ["2. Former", "0,0 %", "12,5 %", "En hausse", ""],
    ]);
    expect(await violations(m.rendu.container)).toEqual([]);
  });

  it("se valide après confirmation", async () => {
    let page = SOUMISE;
    const m = await ouvrir(() => page, "decideur", {
      creations: {
        "/rapports/r-3/decision": () => {
          page = { ...SOUMISE, statut: "valide", decide_le: "2026-10-06T08:00:00Z", decide_par_nom: "Décideur Test" };
          return { corps: {} };
        },
      },
    });
    await userEvent.click(bouton("Valider"));
    expect(ecrits(m)).toHaveLength(0);
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Valider" }));
    const message = await screen.findByText("Mise à jour validée.");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Valider" })).not.toBeInTheDocument());
    expect(document.activeElement).toContainElement(message);
    expect(ecrits(m).map((a) => a.corps)).toEqual([{ statut: "valide" }]);
    expect(screen.getByText(/Décideur Test/)).toBeInTheDocument();
  });

  it("se rejette avec un motif", async () => {
    const m = await ouvrir(SOUMISE, "gestion", { creations: { "/rapports/r-3/decision": () => ({ corps: {} }) } });
    await userEvent.click(bouton("Rejeter"));
    await userEvent.click(bouton("Enregistrer"));
    expect(ecrits(m)).toHaveLength(0);
    await taper("Motif du rejet", "Chiffres à revoir");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("Mise à jour rejetée.");
    expect(ecrits(m)[0]?.corps).toEqual({ statut: "rejete", motif: "Chiffres à revoir" });
  });

  it("jamais par celui qui l'a préparée, ni par le ministère", async () => {
    const { rendu } = await ouvrir({ ...SOUMISE, cree_par: "u-gestion" }, "gestion");
    expect(screen.getByText(/une autre personne doit la valider/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Valider" })).not.toBeInTheDocument();
    rendu.unmount();
    nettoyer();
    await ouvrir(SOUMISE, "focal");
    expect(screen.queryByRole("button", { name: "Valider" })).not.toBeInTheDocument();
  });
});

it("sans trimestre dans l'adresse, la page n'existe pas", async () => {
  await monter(`/projets/${PROJET.id}/mise-a-jour`, { comptes: Object.values(COMPTES), connecteComme: "focal", listes: listesTrimestre(() => VIERGE) });
  expect(await screen.findByRole("heading", { level: 1 })).not.toHaveTextContent("Mise à jour");
});
