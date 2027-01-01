import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { monter, nettoyer } from "../../test/monter";
import { PROJET } from "../../test/projets";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import { FAITE, listesTaches, TACHE } from "../../test/taches";

afterEach(nettoyer);

const COMPTES = [
  unCompte("gestion", { role: "gestionnaire", centrale: true }),
  unCompte("focal", { role: "point_focal", centrale: false, entite_id: PROJET.entite_id }),
  unCompte("autre", { role: "lecteur", centrale: false, entite_id: PROJET.entite_id }),
];
const ouvrir = (chemin: string, qui = "focal", tache = TACHE, creations: FauxServeur["creations"] = {}) =>
  monter(chemin, { comptes: COMPTES, connecteComme: qui, listes: listesTaches(tache), creations });
const fiche = async (qui = "focal", tache = TACHE, creations: FauxServeur["creations"] = {}) => {
  const m = await ouvrir(`/projets/suivi/${tache.id}`, qui, tache, creations);
  await screen.findByRole("heading", { level: 1, name: tache.intitule });
  await screen.findAllByTestId("echange");
  return m;
};
const bouton = (name: string) => screen.getByRole("button", { name });
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");

describe("le tableau de suivi", () => {
  it("dit l'état, chez qui, les échanges et le document qui manque", async () => {
    await ouvrir("/projets?vue=suivi");
    const ligne = await screen.findByTestId("ligne");
    expect(ligne).toHaveTextContent("Réception des forages");
    for (const texte of ["P-1", "En cours", "En retard", "Bailleur", "1 échange", "À déposer : PV signé"]) expect(ligne).toHaveTextContent(texte);
    expect(within(ligne).getByRole("link")).toHaveAttribute("href", `/projets/suivi/${TACHE.id}`);
    expect(await screen.findByText("1 sur 3")).toBeInTheDocument();
    expect(await violations(document.body)).toEqual([]);
  });

  it("une tâche faite offre son document à télécharger", async () => {
    await ouvrir("/projets?vue=suivi", "autre", FAITE);
    const ligne = await screen.findByTestId("ligne");
    expect(ligne).toHaveTextContent("Faite");
    expect(ligne).toHaveTextContent("1 renvoi");
    expect(within(ligne).getByRole("button", { name: /pv-signe\.pdf/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nouvelle tâche" })).not.toBeInTheDocument();
  });

  it("se filtre par retard, et ne montre que le projet ouvert depuis sa fiche", async () => {
    const m = await ouvrir(`/projets/${PROJET.id}?vue=suivi`);
    await screen.findByTestId("ligne");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Retard" }), "true");
    await waitFor(() => expect(m.serveur.appels.some((a) => a.url.includes("filtre.retard=true") && a.url.includes(`projet=${PROJET.id}`))).toBe(true));
  });

  it("ouvre une tâche du projet", async () => {
    const m = await ouvrir(`/projets/${PROJET.id}?vue=suivi`, "focal", TACHE, { "/taches": () => ({ statut: 201, corps: TACHE }) });
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouvelle tâche"));
    const formulaire = within(await screen.findByRole("form"));
    await userEvent.type(formulaire.getByLabelText("Tâche"), "Audit");
    await userEvent.type(formulaire.getByLabelText("Responsable"), "Chef");
    await userEvent.type(formulaire.getByLabelText("Échéance"), "2026-05-01");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByRole("heading", { level: 1, name: TACHE.intitule });
    expect(ecrits(m)[0]?.corps).toMatchObject({ projet_id: PROJET.id, intitule: "Audit", responsable: "Chef", echeance: "2026-05-01" });
  });
});

describe("le plan du PTBA", () => {
  it("groupe les activités par année, dans l'ordre du plan, avec l'état de leur tâche", async () => {
    const m = await ouvrir(`/projets/${PROJET.id}?vue=suivi`);
    expect(await screen.findByRole("heading", { level: 2, name: "Plan du PTBA" })).toBeInTheDocument();
    const lignes = await screen.findAllByTestId("plan-ligne");
    expect(lignes).toHaveLength(2);
    expect(lignes[0]).toHaveTextContent("2026-1");
    expect(lignes[0]).toHaveTextContent("Réception des forages");
    expect(lignes[0]).toHaveTextContent("En cours");
    expect(within(lignes[0]!).getByRole("link")).toHaveAttribute("href", `/projets/suivi/${TACHE.id}`);
    expect(lignes[1]).toHaveTextContent("Formation des agents");
    expect(lignes[1]).toHaveTextContent("À reprendre");
    expect(screen.getByText("1 sur 2 faites")).toBeInTheDocument();
    expect(m.serveur.appels.some((a) => a.url.includes(`/taches/plan?projet=${PROJET.id}`))).toBe(true);
    expect(await violations(document.body)).toEqual([]);
  });

  it("reprend les activités sans tâche d'un clic, puis relit le plan", async () => {
    const m = await monter(`/projets/${PROJET.id}?vue=suivi`, {
      comptes: COMPTES,
      connecteComme: "focal",
      listes: listesTaches(TACHE),
      creations: { "/taches/ptba": () => ({ statut: 201, corps: { creees: 1, taches: [] } }) },
    });
    await screen.findAllByTestId("plan-ligne");
    await userEvent.click(bouton("Reprendre les activités du PTBA"));
    await screen.findByText("1 tâche créée depuis le PTBA.");
    expect(ecrits(m)[0]).toMatchObject({ url: "/api/taches/ptba", corps: { projet_id: PROJET.id } });
    expect(m.serveur.appels.filter((a) => a.url.includes("/taches/plan")).length).toBeGreaterThan(1); // le plan relu
  });

  it("un lecteur voit le plan sans pouvoir reprendre les activités", async () => {
    await monter(`/projets/${PROJET.id}?vue=suivi`, { comptes: COMPTES, connecteComme: "autre", listes: listesTaches(TACHE) });
    await screen.findAllByTestId("plan-ligne");
    expect(screen.queryByRole("button", { name: "Reprendre les activités du PTBA" })).not.toBeInTheDocument();
  });
});

describe("les actions d'une tâche", () => {
  it("montre dans le tableau les étapes franchies, les actions et leur avancement", async () => {
    await ouvrir("/projets?vue=suivi");
    const ligne = await screen.findByTestId("ligne");
    for (const texte of ["Ouverte", "Échanges", "Pièce déposée", "Préparer le PV", "Faire signer", "60 %"]) {
      expect(ligne).toHaveTextContent(texte);
    }
    expect(within(ligne).getByRole("checkbox", { name: "Échanges : franchie" })).toBeChecked();
    expect(within(ligne).getByRole("checkbox", { name: "Pièce déposée : pas encore franchie" })).not.toBeChecked();
    expect(within(ligne).getByRole("checkbox", { name: "Préparer le PV" })).toBeChecked();
    expect(await violations(document.body)).toEqual([]);
  });

  it("coche une action depuis le tableau, et la liste se relit", async () => {
    const m = await monter("/projets?vue=suivi", {
      comptes: COMPTES,
      connecteComme: "focal",
      listes: listesTaches(TACHE),
      modifications: { [`/taches/${TACHE.id}/actions/ac2`]: () => ({ corps: { id: "ac2", faite: true } }) },
    });
    const ligne = await screen.findByTestId("ligne");
    await userEvent.click(within(ligne).getByRole("checkbox", { name: "Faire signer" }));
    await waitFor(() => expect(m.serveur.appels.some((a) => a.methode === "PATCH")).toBe(true));
    expect(m.serveur.appels.find((a) => a.methode === "PATCH")).toMatchObject({
      url: `/api/taches/${TACHE.id}/actions/ac2`,
      corps: { faite: true },
    });
  });

  it("un lecteur voit les cases sans pouvoir les cocher", async () => {
    await monter("/projets?vue=suivi", { comptes: COMPTES, connecteComme: "autre", listes: listesTaches(TACHE) });
    const ligne = await screen.findByTestId("ligne");
    expect(within(ligne).getByRole("checkbox", { name: "Faire signer" })).toBeDisabled();
  });

  it("ajoute une action depuis la fiche de la tâche", async () => {
    const m = await fiche("focal", TACHE, { [`/taches/${TACHE.id}/actions`]: () => ({ statut: 201, corps: { id: "ac3" } }) });
    await userEvent.click(bouton("Ajouter une action"));
    const formulaire = within(await screen.findByRole("form"));
    await userEvent.type(formulaire.getByLabelText("Action"), "Classer le dossier");
    await userEvent.click(bouton("Enregistrer"));
    await waitFor(() => expect(ecrits(m).some((a) => a.url === `/api/taches/${TACHE.id}/actions`)).toBe(true));
    expect(ecrits(m).find((a) => a.url === `/api/taches/${TACHE.id}/actions`)?.corps).toMatchObject({
      intitule: "Classer le dossier",
    });
  });

  it("retire une action depuis la fiche de la tâche", async () => {
    const m = await monter(`/projets/suivi/${TACHE.id}`, {
      comptes: COMPTES,
      connecteComme: "focal",
      listes: listesTaches(TACHE),
      suppressions: { [`/taches/${TACHE.id}/actions/ac2`]: () => ({ statut: 204, corps: null }) },
    });
    await screen.findAllByTestId("echange");
    await userEvent.click(screen.getByRole("button", { name: "Retirer l'action Faire signer" }));
    await waitFor(() => expect(m.serveur.appels.some((a) => a.methode === "DELETE")).toBe(true));
    expect(m.serveur.appels.find((a) => a.methode === "DELETE")?.url).toBe(`/api/taches/${TACHE.id}/actions/ac2`);
  });
});

describe("la tâche", () => {
  it("ne se termine que par le dépôt du document", async () => {
    const m = await fiche("focal", TACHE, { "/documents": () => ({ statut: 201, corps: { id: "d9" } }) });
    expect(screen.queryByRole("button", { name: /marquer|faite/i })).not.toBeInTheDocument();
    await userEvent.click(bouton("Déposer le document et terminer"));
    await userEvent.click(bouton("Joindre"));
    expect(ecrits(m)).toEqual([]); // sans fichier, rien ne part
    await userEvent.upload(screen.getByLabelText("Fichier"), new File(["%PDF-1.4 essai"], "pv.pdf", { type: "application/pdf" }));
    await userEvent.click(bouton("Joindre"));
    await screen.findByText("Le document est déposé : la tâche est faite.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ tache_id: TACHE.id, terminer: "1", type: "preuve" });
  });

  it("raconte les échanges, et garde le document renvoyé", async () => {
    await fiche();
    const lignes = screen.getAllByTestId("echange");
    expect(lignes[0]).toHaveTextContent("Renvoyée pour correction");
    expect(lignes[0]).toHaveTextContent("Il manque la signature");
    expect(within(lignes[1]!).getByRole("button", { name: /pv\.pdf/ })).toBeInTheDocument();
    expect(await violations(document.body)).toEqual([]);
  });

  it("la centrale renvoie une tâche faite, avec un motif", async () => {
    const m = await fiche("gestion", FAITE, { [`/taches/${FAITE.id}/evenements`]: () => ({ statut: 201, corps: {} }) });
    await userEvent.click(bouton("Renvoyer pour correction"));
    await userEvent.click(bouton("Enregistrer"));
    expect(ecrits(m)).toEqual([]);
    await userEvent.type(screen.getByLabelText("Motif"), "Il manque la page 2");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("C'est noté dans l'historique des échanges.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ genre: "renvoyee", chez: "ministere", note: "Il manque la page 2" });
  });

  it("un lecteur regarde sans rien pouvoir faire ; le point focal ne se renvoie pas sa tâche", async () => {
    await fiche("autre");
    expect(screen.queryByRole("button", { name: "Noter un échange" })).not.toBeInTheDocument();
    nettoyer();
    document.body.innerHTML = "";
    await fiche("focal", FAITE);
    expect(screen.queryByRole("button", { name: "Renvoyer pour correction" })).not.toBeInTheDocument();
  });

  it("l'historique des gestes dit qui a fait quoi, et quand", async () => {
    await fiche();
    const lignes = await screen.findAllByTestId("ligne-historique");
    expect(lignes[0]).toHaveTextContent("Création · Échange sur une tâche");
    expect(lignes[0]).toHaveTextContent("Focal Santé");
    expect(lignes[0]).toHaveTextContent("Note : Dossier transmis");
    expect(lignes[1]).toHaveTextContent("Modification · Tâche · Réception des forages");
    expect(lignes[1]).toHaveTextContent("Statut : a_faire → en_cours");
  });
});
