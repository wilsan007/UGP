import { unCompte } from "../../test/serveur";
import { aRole, avecCode } from "./droits";

describe("droits (affichage seulement)", () => {
  it("reconnaît un rôle parmi ceux demandés", () => {
    const { moi } = unCompte("amina", { role: "gestionnaire" });
    expect(aRole(moi, "gestionnaire", "decideur")).toBe(true);
    expect(aRole(moi, "administrateur")).toBe(false);
  });

  it("sans session, ne montre rien", () => {
    expect(aRole(null, "lecteur")).toBe(false);
    expect(aRole(undefined, "lecteur")).toBe(false);
  });

  it("le code à usage unique concerne ceux qui gèrent, signent ou administrent", () => {
    const roles = ["administrateur", "gestionnaire", "decideur", "responsable_entite", "point_focal", "lecteur"] as const;
    expect(roles.filter((role) => avecCode(unCompte("x", { role }).moi))).toEqual(roles.slice(0, 4));
  });
});
