import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { DOSSIER, EVENEMENTS, listesDossiers } from "../../test/dossiers";
import { monter, nettoyer } from "../../test/monter";
import type { FauxServeur } from "../../test/serveur";
import { unCompte } from "../../test/serveur";
import { VIDE } from "../../test/tableau";
import type { Dossier } from "./donnees";
import { frise } from "./donnees";

afterEach(nettoyer);

const COMPTES = [unCompte("gestion", { role: "gestionnaire", centrale: true }), unCompte("focal", { role: "point_focal", centrale: false })];
const ouvrir = (chemin: string, qui = "gestion", reponses: Partial<Pick<FauxServeur, "listes" | "creations">> = {}) =>
  monter(chemin, { comptes: COMPTES, connecteComme: qui, listes: listesDossiers(), ...reponses });
const fiche = async (dossier: Dossier = DOSSIER, reponses: Partial<Pick<FauxServeur, "listes" | "creations">> = {}, qui = "gestion") => {
  const m = await ouvrir(`/dons/dossiers/${dossier.id}`, qui, { listes: listesDossiers(dossier), ...reponses });
  await screen.findByRole("heading", { level: 1, name: dossier.intitule });
  return m;
};
const bouton = (name: string | RegExp) => screen.getByRole("button", { name });
const champ = async (nom: string) => within(await screen.findByRole("form")).findByLabelText(nom, { selector: "input, select, textarea" });
const ecrits = (m: { serveur: FauxServeur }) => m.serveur.appels.filter((a) => a.methode !== "GET");
const evenements = `/dossiers/${DOSSIER.id}/evenements`;

describe("la liste des dossiers", () => {
  it("dit l'étape, chez qui, et depuis combien de jours ; et mène à la fiche", async () => {
    await ouvrir("/dons/dossiers");
    const ligne = await screen.findByTestId("ligne");
    const cellules = within(ligne).getAllByRole("cell").map((c) => c.textContent!.replace(/\s/g, " "));
    expect(cellules).toEqual(["FIN-1 — Vaccination", "Fonds fictif", "Don", expect.stringContaining("900,00"), "Négociation", "Bailleur", "12 jours", "Sans objet"]);
    expect(within(ligne).getByRole("link")).toHaveAttribute("href", `/dons/dossiers/${DOSSIER.id}`);
    expect(screen.getByRole("link", { name: "Financements" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dossiers de financement" })).toHaveAttribute("aria-current", "page");
    expect(await violations(document.body)).toEqual([]);
  });

  it("filtre par nature", async () => {
    const m = await ouvrir("/dons/dossiers");
    await screen.findByTestId("ligne");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Prêt ou don" }), "pret");
    await waitFor(() => expect(m.serveur.appels.at(-1)?.url).toContain("filtre.nature=pret"));
  });

  it("un ministère lit, sans rien pouvoir ouvrir", async () => {
    await ouvrir("/dons/dossiers", "focal");
    await screen.findByTestId("ligne");
    expect(screen.queryByRole("button", { name: "Nouveau dossier" })).not.toBeInTheDocument();
  });

  it("ouvre un dossier avec un montant exact", async () => {
    const m = await ouvrir("/dons/dossiers", "gestion", { creations: { "/dossiers": () => ({ statut: 201, corps: DOSSIER }) } });
    await screen.findByTestId("ligne");
    await userEvent.click(bouton("Nouveau dossier"));
    await userEvent.type(await champ("Code"), "FIN-2");
    await userEvent.type(await champ("Intitulé"), "Écoles");
    await userEvent.selectOptions(await champ("Prêt ou don"), "pret");
    await userEvent.click(await champ("Ministère demandeur"));
    await userEvent.click(await screen.findByRole("option", { name: "SAN — Santé" }));
    await userEvent.click(await champ("Bailleur"));
    await userEvent.click(await screen.findByRole("option", { name: "FF — Fonds fictif" }));
    await userEvent.selectOptions(await champ("Devise"), "USD");
    await userEvent.type(await champ("Montant demandé"), "1 250,5");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByRole("heading", { level: 1, name: "Vaccination" });
    expect(ecrits(m)[0]?.corps).toMatchObject({ code: "FIN-2", nature: "pret", entite_id: DOSSIER.entite_id, montant_demande: "1250.5" });
  });
});

describe("les douze étapes", () => {
  it("se lisent en mots : franchie, non requise, non renseignée, en cours, à venir", async () => {
    await fiche();
    await screen.findAllByTestId("evenement");
    const pas = within(screen.getByRole("region", { name: "Où en est le dossier" })).getAllByRole("listitem");
    expect(pas).toHaveLength(12);
    expect(pas[0]).toHaveTextContent("Visa des FinancesNon renseignée");
    expect(pas[1]).toHaveTextContent("RequêteFranchie · 10/01/2026");
    expect(pas[3]).toHaveTextContent("ÉvaluationNon requise · 01/02/2026");
    expect(pas[4]).toHaveTextContent("NégociationEn cours");
    expect(pas[4]).toHaveAttribute("aria-current", "step");
    expect(pas[6]).toHaveTextContent("SignatureÀ venir");
    expect(await violations(document.body)).toEqual([]);
  });

  it("après un retour, l'étape reprise n'est plus franchie ; un dossier fermé est arrêté", () => {
    const etats = (d: Partial<Dossier>) => frise({ ...DOSSIER, ...d }, EVENEMENTS).map((p) => p.etat);
    expect(etats({ etape: "evaluation" }).slice(1, 5)).toEqual(["franchie", "non_renseignee", "en_cours", "a_venir"]);
    expect(etats({ statut: "refuse" })[4]).toBe("arretee");
    expect(etats({ etape: "entree_vigueur", statut: "en_vigueur" })[1]).toBe("franchie");
  });
});

describe("noter ce qui arrive", () => {
  it("franchit une étape sans pièce, avec la suite proposée", async () => {
    const m = await fiche(DOSSIER, { creations: { [evenements]: () => ({ statut: 201, corps: {} }) } });
    await userEvent.click(bouton("Franchir l'étape"));
    expect(await champ("Le dossier est maintenant chez")).toHaveValue("bailleur");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("C'est noté dans l'historique.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ genre: "franchie", etape: "negociation", chez: "bailleur" });
  });

  it("demande un motif pour une étape non requise et pour un retour", async () => {
    const m = await fiche(DOSSIER);
    await userEvent.click(bouton("Revenir en arrière"));
    await userEvent.selectOptions(await champ("Revenir à"), "evaluation");
    await userEvent.click(bouton("Enregistrer"));
    expect(await champ("Motif")).toHaveAttribute("aria-invalid", "true");
    expect(ecrits(m)).toEqual([]);
  });

  const SIGNATURE: Dossier = { ...DOSSIER, etape: "signature" };

  it("fait joindre la convention d'abord, puis demande ses valeurs", async () => {
    const pieces: { id: string; type: string; nom: string; taille: number }[] = [];
    const m = await fiche(SIGNATURE, {
      listes: listesDossiers(SIGNATURE, EVENEMENTS, pieces),
      creations: {
        "/documents": () => {
          pieces.push({ id: "p9", type: "convention", nom: "convention.pdf", taille: 10 });
          return { statut: 201, corps: {} };
        },
        [evenements]: () => ({ statut: 201, corps: {} }),
      },
    });
    m.serveur.listes["/documents"] = () => ({ corps: { lignes: pieces, total: pieces.length } });
    await userEvent.click(bouton("Franchir l'étape"));
    await screen.findByRole("heading", { name: "Joignez d'abord : Convention" });
    await userEvent.upload(await champ("Fichier"), new File(["%PDF-1.4"], "convention.pdf", { type: "application/pdf" }));
    await userEvent.click(bouton("Joindre"));
    expect(await screen.findByLabelText("Montant de la convention")).toHaveValue("900");
    expect(screen.getByLabelText("Pièce")).toHaveValue("p9");
    expect(screen.getByText(/le don est créé en brouillon/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Début"), "2026-03-01");
    await userEvent.type(screen.getByLabelText("Fin"), "2030-03-01");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("C'est noté dans l'historique.");
    expect(ecrits(m).at(-1)?.corps).toMatchObject({ etape: "signature", document_id: "p9", montant: "900", devise: "USD", date_fin: "2030-03-01" });
  });

  it("un prêt ne promet pas de don ; une fois signé, la demande ne se modifie plus", async () => {
    await fiche({ ...DOSSIER, nature: "pret", etape: "conseil", signe: true });
    expect(screen.getByText(/n'entre dans aucun total de dons/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Modifier" })).not.toBeInTheDocument();
    await userEvent.click(bouton("Revenir en arrière"));
    expect(within(await champ("Revenir à")).getAllByRole("option").map((o) => o.textContent)).toEqual(["À choisir", "Signature"]);
  });

  it("un dossier fermé, ou un ministère, n'a aucun geste", async () => {
    await fiche({ ...DOSSIER, statut: "en_vigueur", etape: "entree_vigueur", jours: null, don_id: "11111111-1111-4111-8111-111111111111" });
    expect(screen.queryByRole("button", { name: "Franchir l'étape" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voir le don" })).toBeInTheDocument();
  });

  it("un ministère lit l'historique sans pouvoir y écrire", async () => {
    await fiche(DOSSIER, {}, "focal");
    expect(await screen.findAllByTestId("evenement")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Franchir l'étape" })).not.toBeInTheDocument();
  });
});

it("le tableau de bord compte prêts et dons à part, et mène aux dossiers à faire avancer", async () => {
  const corps = {
    ...VIDE,
    dossiers: [
      { etape: "requete" as const, dons: 0, prets: 0 },
      { etape: "parlement" as const, dons: 1, prets: 2 },
    ],
    a_faire: { ...VIDE.a_faire, dossiers: [{ id: DOSSIER.id, code: "FIN-1", intitule: "Vaccination", etape: "parlement" as const, chez: "parlement" as const, jours: 40, jours_limite: 12 }] },
  };
  await ouvrir("/tableau-de-bord?vue=a_venir", "gestion", { listes: { ...listesDossiers(), "/tableau-de-bord": () => ({ corps }) } });
  const [ligne, ...reste] = await screen.findAllByTestId("etape-dossiers");
  expect(reste).toEqual([]);
  expect(within(ligne!).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Parlement", "1", "2"]);
  expect(screen.getByRole("link", { name: "FIN-1 — Vaccination" })).toHaveAttribute("href", `/dons/dossiers/${DOSSIER.id}`);
  expect(screen.getByText(/date limite dans 12 jours/)).toBeInTheDocument();
});

describe("la date limite", () => {
  const SIGNE: Dossier = { ...DOSSIER, etape: "parlement", signe: true, date_limite: "2026-05-01", jours_limite: 20 };

  it("dit le temps qui reste pour entrer en vigueur, puis qu'elle est dépassée", async () => {
    await fiche(SIGNE);
    expect(screen.getByText("Date limite pour entrer en vigueur : le 01/05/2026. Il reste 20 jours.")).toBeInTheDocument();
    expect(await violations(document.body)).toEqual([]);
    nettoyer();
    document.body.innerHTML = "";
    await fiche({ ...SIGNE, jours_limite: -3 });
    expect(screen.getByText(/La date limite pour entrer en vigueur était le 01\/05\/2026/)).toBeInTheDocument();
  });

  it("se reporte avec un motif et une nouvelle date", async () => {
    const m = await fiche(SIGNE, { creations: { [evenements]: () => ({ statut: 201, corps: {} }) } });
    await userEvent.click(bouton("Reporter la date limite"));
    await userEvent.type(await champ("Motif"), "Lettre du bailleur");
    await userEvent.click(bouton("Enregistrer"));
    expect(ecrits(m)).toEqual([]);
    await userEvent.type(await champ("Nouvelle date limite"), "2026-09-01");
    await userEvent.click(bouton("Enregistrer"));
    await screen.findByText("C'est noté dans l'historique.");
    expect(ecrits(m)[0]?.corps).toMatchObject({ genre: "report", etape: "parlement", date_limite: "2026-09-01", note: "Lettre du bailleur" });
  });

  it("n'existe pas avant l'approbation du bailleur, et son absence se dit ensuite", async () => {
    await fiche();
    expect(screen.queryByRole("button", { name: "Reporter la date limite" })).not.toBeInTheDocument();
    nettoyer();
    document.body.innerHTML = "";
    await fiche({ ...DOSSIER, etape: "signature" });
    expect(screen.getByText(/Date limite pour signer : non renseignée/)).toBeInTheDocument();
  });

  it("dépassée, se voit dans la liste", async () => {
    await ouvrir("/dons/dossiers", "gestion", { listes: listesDossiers({ ...SIGNE, jours_limite: -3 }) });
    expect(await screen.findByTestId("ligne")).toHaveTextContent("01/05/2026Dépassée");
  });
});
