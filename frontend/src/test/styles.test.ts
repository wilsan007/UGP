import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Des règles de design que jsdom ne voit pas — reprises des tests de TOMOTO (`shared/styles/tokens.test.ts`,
 * `table.test.ts`) : le contraste des jetons dans les deux thèmes, et le repère du défilement des tableaux.
 */
const lire = (chemin: string) => readFileSync(join(process.cwd(), "src", chemin), "utf8");
const tokens = lire("styles/tokens.css");
const liste = lire("shared/liste/liste.css");

function bloc(source: string, ouverture: string): Record<string, string> {
  const debut = source.indexOf(ouverture);
  expect(debut, `bloc introuvable dans tokens.css : ${ouverture}`).toBeGreaterThan(-1);
  const fin = source.indexOf("\n}", debut);
  const resultat: Record<string, string> = {};
  for (const [, nom, valeur] of source.slice(debut, fin).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    resultat[nom as string] = (valeur as string).trim();
  }
  return resultat;
}

const clair = bloc(tokens, ":root {");
const sombre = bloc(tokens, ':root[data-theme="dark"] {');

/** La valeur d'un jeton dans un thème ; un alias `var(--x)` se résout dans ce même thème. */
function valeur(theme: Record<string, string>, nom: string): string {
  const brut = theme[nom] ?? clair[nom] ?? "";
  const alias = /^var\((--[\w-]+)\)$/.exec(brut);
  return alias ? valeur(theme, alias[1] as string) : brut;
}

type Rgb = [number, number, number];

function couleur(texte: string): Rgb | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(texte);
  if (hex) {
    const h = hex[1] as string;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
  }
  // Une couleur translucide (`… / 0.5`) n'est pas un fond plein : ce test ne la juge pas.
  const hsl = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(texte);
  if (!hsl) return null;
  const teinte = Number(hsl[1]);
  const saturation = Number(hsl[2]) / 100;
  const clarte = Number(hsl[3]) / 100;
  const k = (n: number) => (n + teinte / 30) % 12;
  const a = saturation * Math.min(clarte, 1 - clarte);
  const f = (n: number) => clarte - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

const luminance = ([r, g, b]: Rgb) => {
  const f = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

function contraste(a: Rgb, b: Rgb): number {
  const [haut, bas] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (haut + 0.05) / (bas + 0.05);
}

/** Un texte se lit à 4,5:1 au moins ; un trait de commande, à 3:1 (WCAG 2.2, AA). */
const TEXTES: readonly (readonly [string, string])[] = [
  ["--ink", "--bg"],
  ["--ink", "--card"],
  ["--ink", "--sunken"],
  ["--muted", "--bg"],
  ["--muted", "--card"],
  ["--navy", "--card"],
  ["--brand", "--card"],
  ["--brand", "--bg"],
  ["--brand-ink", "--brand"],
  ["--brand", "--brand-soft"],
  ["--ink", "--brand-soft"],
  ["--crit", "--card"],
  ["--crit", "--crit-soft"],
  ["--ok", "--card"],
  ["--ok", "--ok-soft"],
  ["--warn", "--card"],
  ["--warn", "--warn-bg"],
];
const COMMANDES: readonly (readonly [string, string])[] = [
  ["--line-strong", "--card"],
  ["--control", "--card"],
];

const themes: readonly (readonly [string, Record<string, string>])[] = [
  ["clair", clair],
  ["sombre", sombre],
];

function manques(theme: Record<string, string>, paires: readonly (readonly [string, string])[], seuil: number): string[] {
  return paires.flatMap(([texte, fond]) => {
    const a = couleur(valeur(theme, texte));
    const b = couleur(valeur(theme, fond));
    if (!a || !b) return [`${texte} sur ${fond} : couleur illisible`];
    const ratio = contraste(a, b);
    return ratio >= seuil ? [] : [`${texte} sur ${fond} : ${ratio.toFixed(2)} (il faut ${seuil})`];
  });
}

describe("les jetons de couleur", () => {
  for (const [nom, theme] of themes) {
    it(`tiennent le contraste AA des textes, thème ${nom}`, () => {
      expect(manques(theme, TEXTES, 4.5)).toEqual([]);
    });

    it(`tiennent le contraste 3:1 des traits de commande, thème ${nom}`, () => {
      expect(manques(theme, COMMANDES, 3)).toEqual([]);
    });
  }

  it("le thème sombre redéfinit les surfaces et l'encre, pas seulement l'accent", () => {
    const redéfinis = Object.keys(sombre);
    for (const jeton of ["--bg", "--card", "--ink", "--muted", "--brand", "--crit", "--warn", "--ok"]) {
      expect(redéfinis, `le thème sombre ne redéfinit pas ${jeton}`).toContain(jeton);
    }
  });
});

describe("les tables défilantes", () => {
  it("le conteneur est le repère de ses éléments en position absolue", () => {
    // Sans `position: relative`, un texte `visually-hidden` se place par rapport à la page et la
    // fait défiler sur un téléphone.
    expect(liste).toMatch(/\.table-defilante\s*\{[^}]*overflow-x:\s*auto/);
    expect(liste).toMatch(/\.table-defilante\s*\{[^}]*position:\s*relative/);
  });
});
