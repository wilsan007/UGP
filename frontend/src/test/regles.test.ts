import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import fr from "../i18n/fr.json";

/** Des règles du plan (§10.1) que ni TypeScript ni jsdom ne voient : on lit les sources. */
const composants = import.meta.glob(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}", "!./**"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const feuilles = Object.fromEntries(
  Object.keys(import.meta.glob("../**/*.css")).map((f) => [f, readFileSync(resolve(process.cwd(), "src/test", f), "utf8")]),
);
const fautes = (sources: Record<string, string>, motif: RegExp) =>
  Object.entries(sources).flatMap(([fichier, texte]) => [...texte.matchAll(motif)].map((m) => `${fichier} : ${m[0].trim()}`));

describe("règles de design", () => {
  it("aucune couleur écrite dans un composant", () => {
    expect(Object.keys(composants).length).toBeGreaterThan(30);
    expect(fautes(composants, /#[0-9a-f]{3,8}\b(?=["';\s])|\b(rgb|hsl)a?\(/gi)).toEqual([]);
  });

  it("chaque variable CSS employée existe", () => {
    const css = Object.values(feuilles).join("\n");
    const definies = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    definies.add("--h"); // posée par l'écran (voir app/ecrans.ts)
    const employees = [...`${css}\n${Object.values(composants).join("\n")}`.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]);
    expect(employees.length).toBeGreaterThan(100);
    expect([...new Set(employees)].filter((v) => !definies.has(v))).toEqual([]);
  });

  it("un tableau devient des cartes sous 760 px, et un montant n'y est jamais coupé", () => {
    const css = Object.values(feuilles).join("\n");
    expect(css).toMatch(/@container page \(max-width: 760px\)[^@]*\.table\.stacked/);
    expect(css).toMatch(/td \.montant__valeur\s*\{[^}]*white-space:\s*nowrap/);
  });
});

describe("textes", () => {
  it("chaque texte demandé existe dans le fichier de traduction", () => {
    const cles = new Set(Object.keys(fr));
    const existe = (cle: string) => cles.has(cle) || cles.has(`${cle}_other`);
    const demandes = Object.values(composants).flatMap((s) => [...s.matchAll(/\bt\(\s*"([\w.]+)"/g)].map((m) => m[1]!));
    expect(demandes.length).toBeGreaterThan(80);
    expect(demandes.filter((cle) => !existe(cle))).toEqual([]);
  });

  it("aucun texte en dur entre deux balises", () => {
    const jsx = Object.fromEntries(Object.entries(composants).filter(([f]) => f.endsWith(".tsx")));
    // « >Un mot< » sur une ligne, ou un attribut lu à l'écran écrit en toutes lettres.
    expect(fautes(jsx, /<\w[^<>=]*>[^<>{}=;()]*\p{L}{2,}[^<>{}=;()]*<\/|\b(aria-label|title|placeholder|alt|etiquette|legende)="[^"]+"/gu)).toEqual([]);
  });
});
