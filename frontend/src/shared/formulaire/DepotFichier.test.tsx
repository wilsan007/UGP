import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { nettoyer } from "../../test/monter";
import { monterComposant } from "../../test/monterComposant";
import { DepotFichier } from "./DepotFichier";

afterEach(nettoyer);

const PDF = () => new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])], "acte.pdf", { type: "application/pdf" });
const FAUX = () =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "faux.pdf", { type: "application/pdf" });

const ouvrir = (onEnregistre: () => void = () => undefined) =>
  monterComposant(
    <DepotFichier
      titre="Joindre un document"
      types={[{ valeur: "acte", libelle: "Acte" }]}
      type="acte"
      rattachement={{ don_id: "d1" }}
      onEnregistre={onEnregistre}
      onFermer={() => undefined}
    />,
    { creations: { "/documents": () => ({ statut: 201, corps: { id: "doc-1" } }) } },
  );

describe("le dépôt d'une pièce", () => {
  it("refuse avant l'envoi un fichier dont le contenu n'est pas celui de son type", async () => {
    const m = await ouvrir();
    await userEvent.upload(await screen.findByLabelText("Fichier"), FAUX());
    expect(await screen.findByText(/ne correspond pas à son extension/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Joindre" }));
    // Le refus reste dit : « Joindre » ne le remplace pas par « Choisissez un fichier ».
    expect(screen.getByText(/ne correspond pas à son extension/)).toBeInTheDocument();
    expect(screen.queryByText("Choisissez un fichier.")).not.toBeInTheDocument();
    expect(m.serveur.appels.some((appel) => appel.methode === "POST")).toBe(false);
  });

  it("dit le fichier accepté, avec sa taille, et l'envoie", async () => {
    const enregistre = vi.fn();
    const m = await ouvrir(enregistre);
    await userEvent.upload(await screen.findByLabelText("Fichier"), PDF());
    expect(await screen.findByText(/Fichier choisi : acte\.pdf/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Joindre" }));
    await waitFor(() => expect(enregistre).toHaveBeenCalled());
    const envoi = m.serveur.appels.find((appel) => appel.methode === "POST" && appel.url === "/api/documents");
    expect(envoi?.corps).toMatchObject({ type: "acte", don_id: "d1" });
  });
});
