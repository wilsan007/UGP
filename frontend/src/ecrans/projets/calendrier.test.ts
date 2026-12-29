import { PROJET } from "../../test/projets";
import { calendrier } from "./calendrier";

const projet = (date_debut: string, date_fin: string) => ({ ...PROJET, date_debut, date_fin });

describe("l'échelle de la frise", () => {
  it("couvre des années entières, et place chaque date en proportion", () => {
    const c = calendrier([projet("2025-05-01", "2026-03-01")]);
    expect(c.place("2025-01-01")).toBe(0);
    expect(c.place("2026-01-01")).toBe(50);
    expect(c.place("2027-01-01")).toBe(100);
    expect(c.annees).toEqual([{ annee: 2025, place: 0 }, { annee: 2026, place: 50 }]);
  });
  it("s'étend jusqu'au jalon le plus lointain", () => {
    const jalon = { id: "j", intitule: "x", etape: "reception" as const, date_prevue: "2030-02-01", date_reelle: null };
    const c = calendrier([{ ...projet("2025-05-01", "2026-03-01"), jalons: [jalon] }]);
    expect(c.contient("2030-02-01")).toBe(true);
    expect(c.contient("2031-06-01")).toBe(false);
  });
  it("n'écrit pas plus de repères que la place n'en permet", () => {
    expect(calendrier([projet("2000-01-01", "2040-12-31")]).annees.length).toBeLessThanOrEqual(8);
  });
});
