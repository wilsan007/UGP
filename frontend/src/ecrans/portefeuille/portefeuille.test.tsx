import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { listesDons } from "../../test/dons";
import { monter, nettoyer } from "../../test/monter";
import { unCompte } from "../../test/serveur";
import type { DonneesPortefeuille } from "./donnees";

afterEach(nettoyer);

const bilan = { nombre: 2, accorde: "1000.00", depense: "250.00", prevu: "50.00", reste: "750.00", sans_decaissement: 1, montant_sans_decaissement: "240.00" };
const DONNEES: DonneesPortefeuille = {
  devise: "DJF",
  documents: [{ id: "doc-1", type: "portefeuille", nom: "pip.xlsx", taille: 10 }],
  source: "doc-1",
  annees: { depense: [2024], prevu: [2025] },
  total: bilan,
  par_donateur: [{ nom: "Banque africaine", ...bilan }],
  par_domaine: [{ nom: "Eau", ...bilan }],
  dons: [
    { id: "c1", ligne: 2, intitule: "Forages", donateur: "Banque africaine", domaine: "Eau", accorde: "760.00", depense: "250.00", prevu: "50.00", reste: "460.00", a_verifier: "", date_debut: "2022-01-10", date_fin: "2027-12-31", ugp: "UGP Eau", agence_execution: "ONEAD", decaisse_cumule: "300.00" },
    { id: "c2", ligne: 3, intitule: "Filières", donateur: "Banque africaine", domaine: "Eau", accorde: "240.00", depense: "0.00", prevu: "0.00", reste: "240.00", a_verifier: "Montant invraisemblable.", date_debut: null, date_fin: null, ugp: "", agence_execution: "", decaisse_cumule: null },
  ],
};
const COMPTES = [unCompte("gestion", { role: "gestionnaire", centrale: true, organisation: "PIP 2025" }), unCompte("focal")];
const ouvrir = (qui: string, donnees = DONNEES) =>
  monter("/dons/portefeuille", {
    comptes: COMPTES,
    connecteComme: qui,
    listes: { ...listesDons(), "/portefeuille": () => ({ corps: donnees }) },
  });

it("montre les dons avec les mots du tableau de bord, et chaque montant avec son pourcentage", async () => {
  const m = await ouvrir("gestion");
  expect(await screen.findAllByTestId("don")).toHaveLength(2);
  expect(screen.getByText("PIP 2025")).toBeInTheDocument();
  const cases = screen.getAllByTestId("case");
  expect(cases.map((c) => c.querySelector("h3")?.textContent)).toEqual(["Accordé", "Décaissé en 2024", "Décaissement prévu en 2025", "Reste à décaisser"]);
  expect(cases[1]).toHaveTextContent(/25 %.*du montant accordé/);
  expect(cases[3]).toHaveTextContent(/75 %/);
  expect(screen.getByText("1 don sur 2")).toBeInTheDocument();
  expect(screen.getAllByTestId("don")[1]).toHaveTextContent(/Aucun décaissement.*À vérifier : Montant invraisemblable.*24,0\s%\sdu total/);
  expect(m.rendu.container).not.toHaveTextContent(/prêt|tiré|tirage|dormant/i);
  expect(await violations(m.rendu.container)).toEqual([]);
});

it("montre les dates, l'UGP, l'agence et le cumul, et laisse compléter ceux qui manquent", async () => {
  const m = await ouvrir("gestion");
  const [forages, filieres] = await screen.findAllByTestId("don");
  expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(
    expect.arrayContaining(["UGP en charge", "Agence d'exécution", "Début", "Fin", "Décaissements cumulés"]),
  );
  expect(forages).toHaveTextContent(/UGP Eau.*ONEAD.*2022.*2027.*300,00.*39,5/);
  expect(within(filieres!).getAllByText("Non renseigné")).toHaveLength(5);
  await userEvent.click(within(filieres!).getByRole("button", { name: "Compléter : Filières" }));
  await userEvent.type(screen.getByLabelText(/UGP en charge/), "UGP Filières");
  expect(screen.getByLabelText(/Décaissements cumulés/)).toHaveValue("");
  expect(await violations(m.rendu.container)).toEqual([]);
});

it("sans PIP, l'écran le dit", async () => {
  await ouvrir("gestion", { ...DONNEES, source: null, documents: [], dons: [] });
  expect(await screen.findByText(/Aucun PIP n'est chargé/)).toBeInTheDocument();
});

it("un ministère ne trouve pas l'écran", async () => {
  await ouvrir("focal");
  expect(await screen.findByRole("heading", { level: 1 })).not.toHaveTextContent("Dons du PIP");
});
