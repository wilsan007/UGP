import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { appliquerLangue } from "../../i18n";
import { violations } from "../../test/accessibilite";
import { nettoyer } from "../../test/monter";
import { demarrerServeur, unCompte } from "../../test/serveur";
import type { FauxServeur } from "../../test/serveur";
import { Modification } from "./Modification";

beforeEach(async () => {
  await appliquerLangue("fr");
});

afterEach(nettoyer);

const CHAMPS = [
  { nom: "label", etiquette: "Libellé (français)", genre: "texte" as const, obligatoire: true, maximum: 255 },
  {
    nom: "type_journal",
    etiquette: "Type",
    genre: "choix" as const,
    choix: [
      { valeur: "tresorerie", libelle: "Trésorerie" },
      { valeur: "autre", libelle: "Sans contrepartie prédéfinie" },
    ],
  },
  { nom: "prefixe_numero", etiquette: "Préfixe des numéros", genre: "texte" as const, maximum: 12 },
  { nom: "actif", etiquette: "Actif", genre: "booleen" as const },
];

const INITIALES = { label: "Banque", type_journal: "tresorerie", prefixe_numero: "B", actif: true };

function monterModification(options: { modifications?: FauxServeur["modifications"] } = {}) {
  const serveur = demarrerServeur([unCompte("amina")]);
  serveur.ouvrirSession("amina@exemple.test");
  if (options.modifications) serveur.modifications = options.modifications;
  const client = new QueryClient();
  let fermee = false;
  const rendu = render(
    <QueryClientProvider client={client}>
      <Modification
        titre="Modifier le journal BQ"
        chemin="/journaux/BQ/"
        liste="/journaux/"
        champs={CHAMPS}
        initiales={INITIALES}
        onFermer={() => {
          fermee = true;
        }}
      />
    </QueryClientProvider>,
  );
  return { serveur, rendu, ferme: () => fermee };
}

describe("la modale de modification", () => {
  it("préremplit les champs et envoie le PATCH, puis se ferme", async () => {
    const m = monterModification({
      modifications: { "/journaux/BQ/": () => ({ statut: 200, corps: { code: "BQ" } }) },
    });
    expect(screen.getByLabelText("Libellé (français)")).toHaveValue("Banque");
    expect(screen.getByLabelText("Type")).toHaveValue("tresorerie");
    expect(screen.getByRole("checkbox", { name: "Actif" })).toBeChecked();
    await userEvent.type(screen.getByLabelText("Préfixe des numéros"), "Q");
    await userEvent.click(screen.getByRole("checkbox", { name: "Actif" }));
    await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    const appel = m.serveur.appels.find((a) => a.methode === "PATCH");
    expect(appel?.url).toBe("/api/journaux/BQ/");
    expect(appel?.corps).toEqual({ label: "Banque", type_journal: "tresorerie", prefixe_numero: "BQ", actif: false });
    expect(m.ferme()).toBe(true);
  });

  it("monte l'erreur du serveur sous le champ visé, sans fermer", async () => {
    const m = monterModification({
      modifications: {
        "/journaux/BQ/": () => ({
          statut: 422,
          corps: { code: "REGLE_INVALIDE", message: "Le préfixe est déjà pris.", champ: "prefixe_numero" },
        }),
      },
    });
    await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le préfixe est déjà pris.");
    expect(screen.getByLabelText("Préfixe des numéros")).toHaveAttribute("aria-invalid", "true");
    expect(m.ferme()).toBe(false);
  });

  it("affiche un refus global tel quel", async () => {
    monterModification({
      modifications: {
        "/journaux/BQ/": () => ({ statut: 422, corps: { code: "REGLE_INVALIDE", message: "Le journal est utilisé." } }),
      },
    });
    await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le journal est utilisé.");
  });

  it("refuse localement un obligatoire vidé, sans appeler le serveur", async () => {
    const m = monterModification();
    const label = screen.getByLabelText("Libellé (français)");
    await userEvent.clear(label);
    await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Ce champ est obligatoire.")).toBeInTheDocument();
    expect(m.serveur.appels.some((a) => a.methode === "PATCH")).toBe(false);
  });

  it("se ferme avec Échap", async () => {
    const m = monterModification();
    await userEvent.type(screen.getByLabelText("Libellé (français)"), "{Escape}");
    expect(m.ferme()).toBe(true);
  });

  it("n'a aucune violation d'accessibilité", async () => {
    const { rendu } = monterModification();
    expect(await violations(rendu.container)).toEqual([]);
  });
});
