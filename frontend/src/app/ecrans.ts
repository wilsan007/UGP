import { aRole } from "../shared/session/droits";
import type { Moi } from "../shared/session/types";
import type { IconName } from "../shared/ui/icons";

/**
 * Les sept écrans (plan, §10.2) : la seule liste, lue par la barre du bas, la recherche et les routes.
 * `teinte` est un angle de couleur ; on évite le rouge, l'orange et le vert, réservés aux états.
 */
export const ECRANS = [
  { code: "tableau", chemin: "/tableau-de-bord", teinte: 198, visible: () => true },
  { code: "dons", chemin: "/dons", teinte: 262, visible: () => true },
  { code: "projets", chemin: "/projets", teinte: 222, visible: () => true },
  { code: "ptba", chemin: "/ptba", teinte: 292, visible: () => true },
  { code: "decaissements", chemin: "/decaissements", teinte: 182, visible: () => true },
  {
    code: "besoins",
    chemin: "/besoins",
    teinte: 322,
    visible: (moi: Moi) => moi.centrale && aRole(moi, "administrateur", "gestionnaire", "decideur"),
  },
  {
    code: "administration",
    chemin: "/administration",
    teinte: 238,
    // Le décideur n'y lit que l'audit.
    visible: (moi: Moi) => moi.centrale && aRole(moi, "administrateur", "decideur"),
  },
] as const satisfies readonly {
  code: IconName;
  chemin: string;
  teinte: number;
  visible: (moi: Moi) => boolean;
}[];

export type Ecran = (typeof ECRANS)[number];

export const ecransVisibles = (moi: Moi): Ecran[] => ECRANS.filter((e) => e.visible(moi));
