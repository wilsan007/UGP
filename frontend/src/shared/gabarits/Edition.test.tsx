import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { violations } from "../../test/accessibilite";
import { nettoyer } from "../../test/monter";
import { monterComposant } from "../../test/monterComposant";
import { ErreurApi } from "../api/client";
import type { Choix } from "../formulaire/Formulaire";
import { Edition } from "./Edition";
import type { CriteresEdition, ProprietesEdition } from "./Edition";
import type { ChampGabarit } from "./champs";

afterEach(() => {
  nettoyer();
  vi.restoreAllMocks();
});

const apercu = vi.fn(async (criteres: CriteresEdition, page: number) => ({
  page,
  pages: 3,
  contenu: <p>{`Journal ${String(criteres.journal)}, page ${page}, détail ${String(criteres.detail)}`}</p>,
}));

async function ouvrir(proprietes: Partial<ProprietesEdition> = {}) {
  apercu.mockClear();
  const onFermer = vi.fn();
  const m = await monterComposant(
    <Edition
      titre="Édition du journal"
      criteres={[
        { nom: "journal", etiquette: "Journal", genre: "texte", obligatoire: true, parite: "M00-F-021" },
        {
          nom: "ordre",
          etiquette: "Ordre",
          genre: "options",
          choix: [
            { valeur: "date", libelle: "Par date" },
            { valeur: "numero", libelle: "Par numéro" },
          ],
        },
        { nom: "detail", etiquette: "Avec détail", genre: "booleen" },
        { nom: "depuis", etiquette: "Depuis", genre: "date" },
      ]}
      initiaux={{ ordre: "date" }}
      apercu={apercu}
      onFermer={onFermer}
      {...proprietes}
    />,
  );
  await screen.findByRole("heading", { name: "Édition du journal" });
  return { ...m, onFermer };
}

const bouton = (nom: string) => screen.getByRole("button", { name: nom });
const consulter = async () => {
  await userEvent.type(screen.getByRole("textbox", { name: "Journal" }), "BQ");
  await userEvent.click(bouton("Consulter"));
  await screen.findByText(/page 1/);
};

describe("l'édition en deux temps : présélection", () => {
  it("présente les critères, le curseur sur le premier, sans rien produire", async () => {
    await ouvrir();
    expect(screen.getByRole("textbox", { name: "Journal" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "Par date" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Avec détail" })).not.toBeChecked();
    expect(screen.getByLabelText("Depuis")).toHaveAttribute("type", "date");
    expect(apercu).not.toHaveBeenCalled();
  });

  it("refuse un critère obligatoire vide", async () => {
    await ouvrir();
    await userEvent.click(bouton("Consulter"));
    expect(screen.getByRole("alert")).toHaveTextContent("Ce champ est obligatoire.");
    expect(apercu).not.toHaveBeenCalled();
  });

  it("Échap abandonne", async () => {
    const m = await ouvrir();
    await userEvent.keyboard("{Escape}");
    expect(m.onFermer).toHaveBeenCalled();
  });
});

describe("l'édition en deux temps : des critères qui se répondent", () => {
  const VILLES: Record<string, Choix[]> = {
    fr: [{ valeur: "lyon", libelle: "Lyon" }],
    dj: [
      { valeur: "djibouti", libelle: "Djibouti-ville" },
      { valeur: "tadjourah", libelle: "Tadjourah" },
    ],
  };
  const lieu: ChampGabarit[] = [
    {
      nom: "pays",
      etiquette: "Pays",
      genre: "choix",
      choix: [
        { valeur: "fr", libelle: "France" },
        { valeur: "dj", libelle: "Djibouti" },
      ],
    },
    {
      nom: "ville",
      etiquette: "Ville",
      genre: "choix",
      libelleVide: "Toutes les villes",
      choixSelon: (valeurs) => VILLES[String(valeurs.pays)] ?? [],
    },
  ];
  const libelles = (nom: string) => within(screen.getByLabelText(nom)).getAllByRole("option").map((o) => o.textContent);

  it("propose les choix d'un critère selon la valeur d'un autre", async () => {
    await ouvrir({ criteres: lieu });
    expect(libelles("Ville")).toEqual(["Toutes les villes"]);
    await userEvent.selectOptions(screen.getByLabelText("Pays"), "dj");
    expect(libelles("Ville")).toEqual(["Toutes les villes", "Djibouti-ville", "Tadjourah"]);
    await userEvent.selectOptions(screen.getByLabelText("Ville"), "tadjourah");
    await userEvent.selectOptions(screen.getByLabelText("Pays"), "fr");
    expect(libelles("Ville")).toEqual(["Toutes les villes", "Lyon"]);
  });

  it("dit ce que veut dire le choix vide, « À choisir » à défaut", async () => {
    await ouvrir({ criteres: lieu });
    expect(libelles("Pays")[0]).toBe("À choisir");
    expect(libelles("Ville")[0]).toBe("Toutes les villes");
  });

  it("garde un libellé vide à une recherche, qui le montre quand elle est vide", async () => {
    await ouvrir({
      criteres: [
        { nom: "compte", etiquette: "Compte", genre: "combo", libelleVide: "Tous les comptes", parcourir: true, source: { chemin: "/comptes/", option: (e: { code: string }) => ({ code: e.code, libelle: e.code }) } },
      ],
    });
    expect(screen.getByRole("combobox", { name: "Compte" })).toHaveAttribute("placeholder", "Tous les comptes");
  });

  describe("quand ils se contredisent", () => {
    const debutFin: ChampGabarit[] = [
      { nom: "debut", etiquette: "Début", genre: "texte" },
      { nom: "fin", etiquette: "Fin", genre: "texte" },
    ];
    const inverses = vi.fn((c: CriteresEdition) => (Number(c.fin) < Number(c.debut) ? { fin: "mot_de_passe.different" } : {}));

    it("refuse l'aperçu, dit lequel est fautif et y place le curseur", async () => {
      inverses.mockClear();
      await ouvrir({ criteres: debutFin, verifier: inverses });
      await userEvent.type(screen.getByRole("textbox", { name: "Début" }), "5");
      await userEvent.type(screen.getByRole("textbox", { name: "Fin" }), "2");
      await userEvent.click(bouton("Consulter"));
      expect(await screen.findByRole("alert")).toHaveTextContent("Les deux saisies du nouveau mot de passe diffèrent.");
      expect(screen.getByRole("textbox", { name: "Fin" })).toHaveFocus();
      expect(inverses).toHaveBeenCalledWith({ debut: "5", fin: "2" });
      expect(apercu).not.toHaveBeenCalled();
    });

    it("laisse passer les critères une fois corrigés", async () => {
      await ouvrir({ criteres: debutFin, verifier: inverses });
      await userEvent.type(screen.getByRole("textbox", { name: "Début" }), "5");
      await userEvent.type(screen.getByRole("textbox", { name: "Fin" }), "2");
      await userEvent.click(bouton("Consulter"));
      await userEvent.clear(screen.getByRole("textbox", { name: "Fin" }));
      await userEvent.type(screen.getByRole("textbox", { name: "Fin" }), "7");
      await userEvent.click(bouton("Consulter"));
      await waitFor(() => expect(apercu).toHaveBeenCalledTimes(1));
      expect(apercu.mock.calls[0]?.[0]).toEqual({ debut: "5", fin: "7" });
    });

    it("ne compare rien tant qu'un critère est invalide en lui-même", async () => {
      inverses.mockClear();
      await ouvrir({ criteres: [{ nom: "debut", etiquette: "Début", genre: "texte", obligatoire: true }, debutFin[1] as ChampGabarit], verifier: inverses });
      await userEvent.click(bouton("Consulter"));
      expect(await screen.findByRole("alert")).toHaveTextContent("Ce champ est obligatoire.");
      expect(inverses).not.toHaveBeenCalled();
    });
  });
});

describe("l'édition en deux temps : aperçu", () => {
  it("montre l'aperçu des critères saisis, page par page", async () => {
    await ouvrir();
    await userEvent.click(screen.getByRole("radio", { name: "Par numéro" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Avec détail" }));
    await consulter();
    expect(apercu.mock.calls[0]?.[0]).toEqual({ journal: "BQ", ordre: "numero", detail: true, depuis: "" });
    expect(screen.getByText("Journal BQ, page 1, détail true")).toBeInTheDocument();
    expect(screen.getByText("Page 1 sur 3")).toBeInTheDocument();
    expect(bouton("Page précédente")).toBeDisabled();
    await userEvent.click(bouton("Page suivante"));
    expect(await screen.findByText(/page 2/)).toBeInTheDocument();
    expect(screen.getByText("Page 2 sur 3")).toBeInTheDocument();
  });

  it("agrandit et réduit l'aperçu", async () => {
    await ouvrir();
    await consulter();
    const region = screen.getByRole("region", { name: "Aperçu" });
    expect(region.firstElementChild).toHaveAttribute("data-agrandissement", "100");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Agrandissement" }), "150");
    expect(region.firstElementChild).toHaveAttribute("data-agrandissement", "150");
  });

  it("revient aux critères, gardés, par le bouton ou par Échap", async () => {
    const m = await ouvrir();
    await consulter();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("BQ");
    await userEvent.click(bouton("Consulter"));
    await userEvent.click(await screen.findByRole("button", { name: "Modifier les critères" }));
    expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("BQ");
    expect(m.onFermer).not.toHaveBeenCalled();
  });

  it("montre le motif du refus et permet de réessayer", async () => {
    const refusee = vi.fn(async () => {
      throw new ErreurApi(422, "REGLE_INVALIDE", "Le mapping est incomplet");
    });
    await ouvrir({ apercu: refusee });
    await userEvent.type(screen.getByRole("textbox", { name: "Journal" }), "BQ");
    await userEvent.click(bouton("Consulter"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le mapping est incomplet");
    await userEvent.click(bouton("Réessayer"));
    expect(refusee).toHaveBeenCalledTimes(2);
  });
});

describe("l'édition en deux temps : téléchargement", () => {
  const preparer = () => {
    const clics: string[] = [];
    URL.createObjectURL = vi.fn(() => "blob:essai");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clics.push(`${this.download} ${this.href}`);
    });
    return clics;
  };

  it("sans export fourni, le dit et n'invente aucun bouton", async () => {
    await ouvrir();
    await consulter();
    expect(screen.queryByRole("button", { name: /Télécharger/ })).not.toBeInTheDocument();
    expect(screen.getByText("Export non disponible pour cette édition.")).toBeInTheDocument();
  });

  it("télécharge le fichier produit pour les critères de l'aperçu", async () => {
    const clics = preparer();
    const produire = vi.fn(async () => ({ nom: "journal-BQ.pdf", contenu: new Blob(["%PDF"]) }));
    await ouvrir({ exports: [{ format: "pdf", produire }, { format: "excel", produire }] });
    await consulter();
    expect(bouton("Télécharger en Excel")).toBeInTheDocument();
    await userEvent.click(bouton("Télécharger en PDF"));
    expect(await screen.findByText("journal-BQ.pdf téléchargé.")).toBeInTheDocument();
    expect(produire).toHaveBeenCalledWith({ journal: "BQ", ordre: "date", detail: false, depuis: "" });
    expect(clics).toEqual(["journal-BQ.pdf blob:essai"]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:essai");
  });

  it("un export refusé garde l'aperçu et montre le motif", async () => {
    preparer();
    await ouvrir({
      exports: [
        {
          format: "pdf",
          produire: async () => {
            throw new ErreurApi(403, "ACCES_REFUSE", "L'habilitation « exporter » est requise");
          },
        },
      ],
    });
    await consulter();
    await userEvent.click(bouton("Télécharger en PDF"));
    expect(await screen.findByRole("alert")).toHaveTextContent("exporter");
    expect(screen.getByText(/page 1/)).toBeInTheDocument();
  });
});

describe("l'édition en deux temps : accessibilité", () => {
  it("n'a aucune violation, en présélection comme en aperçu", async () => {
    const m = await ouvrir({ exports: [{ format: "pdf", produire: vi.fn() }] });
    expect(await violations(m.rendu.container)).toEqual([]);
    await consulter();
    expect(within(screen.getByRole("group", { name: "Outils de l’aperçu" })).getAllByRole("button").length).toBeGreaterThan(2);
    expect(await violations(m.rendu.container)).toEqual([]);
  });
});
