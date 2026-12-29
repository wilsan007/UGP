import { codeSuivant } from "./suivant";

describe("le code proposé pour l'élément suivant", () => {
  it.each([
    ["F-001", "F-002"],
    ["6011", "6012"],
    ["F-099", "F-100"],
    ["A9", "A10"],
    ["60110000000000000009", "60110000000000000010"], // au-delà de la précision d'un nombre
  ])("après %s vient %s", (code, suivant) => {
    expect(codeSuivant(code)).toBe(suivant);
  });

  it.each(["FOURNISSEUR", "", "12-A"])("ne devine rien après « %s »", (code) => {
    expect(codeSuivant(code)).toBe("");
  });
});
