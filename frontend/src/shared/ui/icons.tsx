import type { ReactNode } from "react";

/** Icônes au trait, (grille 24, trait 1,75). Décoratives : le texte voisin porte le sens. */
const PATHS = {
  // Un par écran
  tableau: "M4 20h16M7 16v-4M12 16V7M17 16v-6",
  dons: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h4",
  projets: "M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6",
  ptba: "M4 5h16v15H4zM4 9.5h16M9.3 9.5V20M14.6 9.5V20M4 14.7h16",
  decaissements: "M3 7h18v10H3zM12 14.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM6 10v4M18 10v4",
  besoins: "M4 20V10M10 20V4M16 20v-7M21 20H3M20 8l-3-3",
  administration: "M8.5 15.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12.5 11H21v3.5M17 11v3",
  // Gestes et états
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20",
  logout: "M10 4H5v16h5M14 8l4 4-4 4M18 12H9",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 4L2.5 20h19zM12 10v4.5M12 17.2v.1",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.7v.1",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2",
  plus: "M12 5v14M5 12h14",
  back: "M15 5l-7 7 7 7",
  forward: "M9 5l7 7-7 7",
  print: "M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 21a7.5 7.5 0 0 1 15 0",
  offline: "M3 3l18 18M8.5 15.5a5 5 0 0 1 5.5-1M5 12a10 10 0 0 1 4-2.4M13 9a10 10 0 0 1 6 3M2.5 8.5A15 15 0 0 1 6 6.3M10 5a15 15 0 0 1 11.5 3.5M12 19v.1",
  security: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2.5",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.7 2.2c-.8.5-1.2 1-1.2 1.8M12 16.7v.1",
  // Thème : soleil pour le clair, lune pour le sombre
  soleil:
    "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2.5v2.2M12 19.3v2.2M4.2 12H2M22 12h-2.2M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6",
  lune: "M20 14.7A8.7 8.7 0 0 1 9.3 4 8.7 8.7 0 1 0 20 14.7z",
  // Rafraîchir une page
  actualiser: "M20 12a8 8 0 1 1-2.4-5.7M20 4v4.6h-4.6",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }): ReactNode {
  return (
    <svg
      className={`icon icon-${name}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Marque : trois barres qui montent, sur une tuile azur et violette. */
export function Mark({ size = 36 }: { size?: number }): ReactNode {
  return (
    <span className="mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M6 18v-5M12 18V6M18 18v-9" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
      </svg>
    </span>
  );
}
