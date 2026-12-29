import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { DOSSIER, listesDossiers } from "../../test/dossiers";
import { monter, nettoyer } from "../../test/monter";
import { listesProjets, PROJET } from "../../test/projets";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import { TACHE } from "../../test/taches";
import type { MiseEnPlace, Projet } from "./donnees";

afterEach(nettoyer);

const COMPTES = [
  unCompte("gestion", { role: "gestionnaire", centrale: true }),
  unCompte("focal", { role: "point_focal", centrale: false, entite_id: PROJET.entite_id }),
  unCompte("lecteur", { role: "lecteur", centrale: false, entite_id: PROJET.entite_id }),
];
const PASSATION: Projet = { ...PROJET, etape: "passation" };
const ETAT: MiseEnPlace = { coordonnateur: true, compte: false, prealables: 3, prealables_ouverts: 2, prete: false, reprise_motif: "" };
const PREALABLE = { ...TACHE, condition: "execution" as const, intitule: "Manuel de procédures" };
const page = (lignes: unknown[]) => () => ({ corps: { lignes, total: lignes.length } });
const ouvrir = async (qui = "focal", projet = PASSATION, etat = ETAT, creations: FauxServeur["creations"] = {}) => {
  const base = `/projets/${projet.id}`;
  const m = await monter(`${base}?vue=mise_en_place`, {
    comptes: COMPTES,
    connecteComme: qui,
    creations,
    listes: listesProjets(projet, {
      [`${base}/mise-en-place`]: () => ({ corps: etat }),
      [`${base}/membres`]: page([{ id: "m1", nom: "Nom fictif", fonction: "coordonnateur", date_debut: "2026-01-01", date_fin: null }]),
      [`${base}/comptes`]: page([{ id: "c1", intitule: "Compte désigné", banque: "Banque fictive", devise: "USD", numero_fin: "0417", ouvert_le: "2026-01-01", ferme_le: null }]),
      "/taches": page([PREALABLE]),
    }),
  });
  await screen.findByRole("heading", { name: "Préalables" });
  await screen.findByText("Nom fictif");
  return m;
};
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");

describe("la mise en place d'un projet", () => {
  it("dit ce qui manque avant l'exécution, et ne montre que la fin du numéro de compte", async () => {
    await ouvrir();
    expect(screen.getByText(/ne peut pas encore passer à l'étape « Exécution »/)).toBeInTheDocument();
    expect(screen.getByText("Manque")).toBeInTheDocument();
    expect(screen.getByText("1 sur 3")).toBeInTheDocument();
    expect(await screen.findByText("•••• 0417")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Manuel de procédures" })).toHaveAttribute("href", `/projets/suivi/${TACHE.id}`);
    expect(await violations(document.body)).toEqual([]);
  });

  it("désigne une personne", async () => {
    const m = await ouvrir("focal", PASSATION, ETAT, { [`/projets/${PROJET.id}/membres`]: () => ({ statut: 201, corps: { nom: "Autre nom" } }) });
    await userEvent.click(screen.getByRole("button", { name: "Désigner une personne" }));
    const f = within(await screen.findByRole("form"));
    await userEvent.type(f.getByLabelText("Nom"), "Autre nom");
    await userEvent.selectOptions(f.getByLabelText("Fonction"), "finances");
    await userEvent.click(f.getByRole("button", { name: "Enregistrer" }));
    await screen.findByText("C'est enregistré : Autre nom.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ nom: "Autre nom", fonction: "finances" });
  });

  it("ajoute la liste habituelle des préalables", async () => {
    const m = await ouvrir("focal", PASSATION, ETAT, { [`/projets/${PROJET.id}/prealables`]: () => ({ statut: 201, corps: { ajoutes: 2 } }) });
    await userEvent.click(screen.getByRole("button", { name: "Ajouter la liste habituelle" }));
    await userEvent.type(within(await screen.findByRole("form")).getByLabelText("Échéance"), "2026-09-01");
    await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await screen.findByText("2 préalables ajoutés.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ responsable: PROJET.responsable, echeance: "2026-09-01" });
  });

  it("un projet ancien dit pourquoi il est déjà en exécution, sans nouveau préalable", async () => {
    await ouvrir("focal", PROJET, { ...ETAT, reprise_motif: "Commencé en 2024" });
    expect(screen.getByText(/Commencé en 2024/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ajouter une condition" })).not.toBeInTheDocument();
  });

  it("un lecteur lit, sans aucun geste", async () => {
    await ouvrir("lecteur");
    for (const name of ["Désigner une personne", "Inscrire un compte", "Ajouter la liste habituelle", "Ajouter une condition"])
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });
});

describe("les conditions d'un accord", () => {
  const dossier = async (qui: string, d = DOSSIER, creations: FauxServeur["creations"] = {}) => {
    const m = await monter(`/dons/dossiers/${d.id}?vue=conditions`, {
      comptes: COMPTES,
      connecteComme: qui,
      creations,
      listes: { ...listesDossiers(d), "/taches": page([{ ...TACHE, projet_id: null, dossier_id: d.id, condition: "entree_vigueur", intitule: "Manuel adopté" }]) },
    });
    await screen.findByText("Manuel adopté");
    return m;
  };

  it("se comptent sur la fiche et disent ce qu'elles bloquent", async () => {
    await dossier("focal", { ...DOSSIER, conditions_ouvertes: 2 });
    expect(screen.getByText("2 conditions restent à remplir avant l'entrée en vigueur.")).toBeInTheDocument();
    expect(screen.getByText("Avant l'entrée en vigueur")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ajouter une condition" })).not.toBeInTheDocument();
  });

  it("s'ajoutent avec leur moment ; une fois l'accord en vigueur, l'entrée en vigueur n'est plus proposée", async () => {
    const m = await dossier("gestion", { ...DOSSIER, statut: "en_vigueur", etape: "entree_vigueur", jours: null }, {
      "/taches": () => ({ statut: 201, corps: { ...TACHE, intitule: "Audit annuel" } }),
    });
    await userEvent.click(screen.getByRole("button", { name: "Ajouter une condition" }));
    const f = within(await screen.findByRole("form"));
    expect(within(f.getByLabelText("À remplir")).getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual(["", "premier_versement", "engagement"]);
    await userEvent.selectOptions(f.getByLabelText("À remplir"), "engagement");
    await userEvent.type(f.getByLabelText("Condition"), "Audit annuel");
    await userEvent.type(f.getByLabelText("Responsable"), "Chef");
    await userEvent.type(f.getByLabelText("Échéance"), "2026-09-01");
    await userEvent.click(f.getByRole("button", { name: "Enregistrer" }));
    await screen.findByText("Condition ajoutée : Audit annuel.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ dossier_id: DOSSIER.id, condition: "engagement" });
  });
});
