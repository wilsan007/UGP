import { readFileSync } from "node:fs";
import { join } from "node:path";

// jsdom ne charge pas le CSS (`css: false`) : ce test lit la feuille de style, parce que c'est elle
// qui, en navigateur, décide si l'attribut `hidden` cache réellement un panneau.
const css = readFileSync(join(process.cwd(), "src/shared/formulaire/formulaire.css"), "utf8");

describe("panneaux masqués par l'attribut hidden", () => {
  it("un panneau d'onglet de l'entête masqué ne s'affiche pas malgré display: grid", () => {
    expect(css).toMatch(/\.formulaire__champs\s*\{[^}]*display:\s*grid/);
    expect(css).toMatch(/\.formulaire__champs\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});
