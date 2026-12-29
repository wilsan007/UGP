import { aujourdhui, bornesPeriode, dateIsoValide, joursEntre, jourSuivant, minuitLocal } from "./dates";

describe("les jours, en heure locale", () => {
  it("le jour suivant passe le mois et l'année, et connaît le 29 février", () => {
    expect(jourSuivant("2026-12-31")).toBe("2027-01-01");
    expect(jourSuivant("2026-02-28")).toBe("2026-03-01");
    expect(jourSuivant("2028-02-28")).toBe("2028-02-29");
    expect(jourSuivant("2028-02-29")).toBe("2028-03-01");
  });

  it("compte les jours entre deux dates, année comprise", () => {
    expect(joursEntre("2026-09-29", "2026-09-29")).toBe(0);
    expect(joursEntre("2026-09-29", "2026-10-01")).toBe(2);
    expect(joursEntre("2026-12-31", "2027-01-02")).toBe(2);
    expect(joursEntre("2024-02-28", "2024-03-01")).toBe(2);
  });

  it("un jour se lit à minuit local, jamais à minuit UTC", () => {
    const jour = minuitLocal("2026-09-29");
    expect([jour.getFullYear(), jour.getMonth() + 1, jour.getDate(), jour.getHours()]).toEqual([2026, 9, 29, 0]);
  });

  it("une période inclusive finit la veille du jour suivant, à minuit local", () => {
    const { debut, finExclusive } = bornesPeriode("2026-09-29", "2026-09-30");
    expect(aujourdhui(debut)).toBe("2026-09-29");
    expect(aujourdhui(finExclusive)).toBe("2026-10-01");
    expect(finExclusive.getHours()).toBe(0);
    expect(joursEntre("2026-09-29", aujourdhui(finExclusive))).toBe(2);
  });

  it("une période d'un seul jour contient ce jour et pas le suivant", () => {
    const { debut, finExclusive } = bornesPeriode("2026-09-29", "2026-09-29");
    expect(debut.getTime()).toBeLessThan(finExclusive.getTime());
    expect(joursEntre(aujourdhui(debut), aujourdhui(finExclusive))).toBe(1);
  });

  it("le 31 février n'est pas une date", () => {
    expect(dateIsoValide("2026-02-31")).toBe(false);
    expect(dateIsoValide("2026-02-28")).toBe(true);
  });
});
