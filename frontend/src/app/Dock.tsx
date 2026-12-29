import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { Moi } from "../shared/session/types";
import { Icon } from "../shared/ui/icons";
import { ecransVisibles } from "./ecrans";
import "./dock.css";

/** La barre du bas : une tuile par écran que le rôle ouvre, chacune à sa teinte. */
export function Dock({ moi, chemin }: { moi: Moi; chemin: string }) {
  const { t } = useTranslation();
  const barre = useRef<HTMLElement>(null);
  // Sur un téléphone la barre défile : la tuile de l'écran ouvert doit rester sous les yeux.
  useEffect(() => {
    barre.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [chemin]);
  return (
    <nav ref={barre} className="dock" aria-label={t("commun.navigation")}>
      <ul className="dock__tuiles">
        {ecransVisibles(moi).map((e) => (
          <li key={e.code}>
            <Link to={e.chemin} className="dock__tuile tinted" style={{ "--h": e.teinte } as CSSProperties}>
              <span className="dock__icone">
                <Icon name={e.code} size={22} />
              </span>
              <span className="dock__nom">{t(`ecran.${e.code}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
