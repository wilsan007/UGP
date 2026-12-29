import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { capterTelechargements } from "../../test/fichiers";
import { nettoyer } from "../../test/monter";
import { monterComposant } from "../../test/monterComposant";
import type { Reponses } from "../../test/monterComposant";
import { ImportTableur } from "./ImportTableur";

afterEach(nettoyer);

const CSV = () => new File(["Code;Nom;Type\nBM;Banque;multilateral\n"], "donateurs.csv", { type: "text/csv" });

const ouvrir = (reponses: Reponses = {}) =>
  monterComposant(<ImportTableur genre="dons" onFermer={() => undefined} />, reponses);

const choisir = async (fichier: File = CSV()) =>
  userEvent.upload(await screen.findByLabelText("Tableur"), fichier);

it("dit les refus ligne par ligne, et ne propose pas d'importer", async () => {
  const m = await ouvrir({
    creations: {
      "/imports/dons": () => ({
        corps: { lignes: 2, acceptees: 1, refus: [{ ligne: 3, champ: "donateur", message: "Donateur inconnu : « ZZ »." }] },
      }),
    },
  });
  await choisir();
  await userEvent.click(screen.getByRole("button", { name: "Contrôler" }));
  expect(await screen.findByText(/1 refus : rien ne sera importé/)).toBeInTheDocument();
  const tableau = within(screen.getByRole("table"));
  expect(tableau.getByText("Donateur")).toBeInTheDocument(); // la colonne, en français
  expect(tableau.getByRole("cell", { name: "3" })).toBeInTheDocument();
  expect(tableau.getByText("Donateur inconnu : « ZZ ».")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Importer les/ })).not.toBeInTheDocument();
  expect(m.serveur.appels.find((appel) => appel.methode === "POST")?.url).toBe("/api/imports/dons?controler=1");
});

it("n'importe qu'après un contrôle sans refus, puis dit ce qui est importé", async () => {
  const m = await ouvrir({ creations: { "/imports/dons": () => ({ statut: 201, corps: { lignes: 2, acceptees: 2, refus: [] } }) } });
  await choisir();
  await userEvent.click(screen.getByRole("button", { name: "Contrôler" }));
  expect(await screen.findByText("Contrôle fait : 2 lignes, aucune n'est refusée.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Importer les 2 lignes" }));
  expect(await screen.findByText("2 lignes importées.")).toBeInTheDocument();
  await waitFor(() =>
    expect(m.serveur.appels.filter((appel) => appel.methode === "POST").map((appel) => appel.url)).toEqual([
      "/api/imports/dons?controler=1",
      "/api/imports/dons",
    ]),
  );
});

it("un refus à l'import montre quand même le rapport, et ne dit rien d'importé", async () => {
  let appels = 0;
  const refus = { ligne: 2, champ: "date_fin", message: "La fin précède le début du don." };
  await ouvrir({
    creations: {
      "/imports/dons": () => {
        appels += 1;
        return appels === 1
          ? { corps: { lignes: 2, acceptees: 2, refus: [] } }
          : { statut: 422, corps: { code: "IMPORT_REFUSE", message: "Import refusé : rien n'a été écrit.", lignes: 2, acceptees: 1, refus: [refus] } };
      },
    },
  });
  await choisir();
  await userEvent.click(screen.getByRole("button", { name: "Contrôler" }));
  await screen.findByText("Contrôle fait : 2 lignes, aucune n'est refusée.");
  await userEvent.click(screen.getByRole("button", { name: "Importer les 2 lignes" }));
  expect(await screen.findByText("Import refusé : rien n'a été écrit.")).toBeInTheDocument();
  expect(screen.getByText("La fin précède le début du don.")).toBeInTheDocument();
  expect(screen.queryByText(/lignes importées/)).not.toBeInTheDocument();
});

it("refuse un fichier qui n'est pas un tableur, avant tout envoi", async () => {
  const m = await ouvrir();
  // `accept` de l'input écarterait le fichier avant nous : ici on veut voir le contrôle dire non.
  const utilisateur = userEvent.setup({ applyAccept: false });
  await utilisateur.upload(await screen.findByLabelText("Tableur"), new File(["%PDF-1.4"], "liste.pdf", { type: "application/pdf" }));
  expect(await screen.findByText("Tableur attendu : un fichier .xlsx ou .csv.")).toBeInTheDocument();
  await utilisateur.click(screen.getByRole("button", { name: "Contrôler" }));
  expect(m.serveur.appels.some((appel) => appel.methode === "POST")).toBe(false);
});

it("télécharge le modèle du serveur", async () => {
  const noms = capterTelechargements();
  const m = await ouvrir({ listes: { "/imports/dons/modele.xlsx": () => ({ corps: {} }) } });
  await userEvent.click(await screen.findByRole("button", { name: "Télécharger le modèle" }));
  await waitFor(() => expect(m.serveur.appels.some((appel) => appel.url === "/api/imports/dons/modele.xlsx")).toBe(true));
  expect(noms).toHaveLength(1);
});
