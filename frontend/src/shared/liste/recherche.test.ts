import { adresseExport, avecFiltre, filtresActifs, parametresListe, sansFiltres, validerRecherche } from "./recherche";

describe("l'adresse d'une liste", () => {
  it("garde ce qui est valide", () => {
    expect(validerRecherche({ page: 3, q: " eau ", tri: "montant" })).toEqual({ page: 3, q: "eau", tri: "montant" });
  });

  it("garde un texte cherché que le routeur a lu comme un nombre", () => {
    expect(validerRecherche({ q: 2026 }).q).toBe("2026");
  });

  it("écrase tout ce qui ne l'est pas", () => {
    const rien = { page: undefined, q: undefined, tri: undefined };
    expect(validerRecherche({ page: 0, q: "  ", tri: "a b" })).toEqual(rien);
    expect(validerRecherche({ page: 1.5, q: { a: 1 }, tri: "-montant" })).toEqual(rien);
    expect(validerRecherche({ page: "2", q: ["a"], tri: 4 })).toEqual(rien);
  });

  it("ne cherche pas plus long que ce que le serveur lit", () => {
    expect(validerRecherche({ q: "a".repeat(300) }).q).toHaveLength(100);
  });

  it("garde un filtre de colonne, et écarte un nom ou une valeur qui n'ont pas de sens", () => {
    expect(validerRecherche({ "filtre.statut": " actif ", "filtre.actif": "true", "filtre.vide": "  " })).toEqual({
      page: undefined,
      q: undefined,
      tri: undefined,
      "filtre.statut": "actif",
      "filtre.actif": "true",
    });
    expect(validerRecherche({ "filtre.a b": "x", "filtre.": "x", filtre: "x", "filtre.nombre": true })).toEqual({
      page: undefined,
      q: undefined,
      tri: undefined,
    });
  });

  it("écrit la demande envoyée au serveur, et seulement ce qu'il connaît", () => {
    expect(parametresListe({})).toBe("page=1");
    expect(parametresListe({ page: 2, q: "a&b", tri: "nom" })).toBe("page=2&q=a%26b&tri=nom");
    expect(parametresListe({ page: 2, "filtre.statut": "actif" })).toBe("page=2&filtre.statut=actif");
  });

  it("demande le classeur avec la même recherche et les mêmes filtres, sans page ni tri", () => {
    expect(adresseExport("/exports/dons.xlsx", { page: 3, tri: "montant" })).toBe("/exports/dons.xlsx");
    expect(adresseExport("/exports/dons.xlsx", { q: "a&b", page: 3 })).toBe("/exports/dons.xlsx?q=a%26b");
    expect(adresseExport("/exports/dons.xlsx", { page: 3, "filtre.statut": "actif" })).toBe(
      "/exports/dons.xlsx?filtre.statut=actif",
    );
  });

  it("pose et efface un filtre sans perdre la recherche ni le tri", () => {
    const depart = { q: "eau", tri: "montant", page: 2, "filtre.statut": "actif" };
    expect(avecFiltre(depart, "statut", "clos")).toEqual({ q: "eau", tri: "montant", "filtre.statut": "clos" });
    expect(avecFiltre(depart, "statut", "")).toEqual({ q: "eau", tri: "montant", "filtre.statut": undefined });
    expect(sansFiltres(depart)).toEqual({ page: undefined, q: "eau", tri: "montant" });
    expect(filtresActifs(depart)).toEqual([["statut", "actif"]]);
  });
});
