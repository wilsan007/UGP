import { useTranslation } from "react-i18next";

import { Icon } from "./icons";
import { setTheme, useThemeEffectif } from "./theme";
import "./ui.css";

/**
 * Bascule du thème : un soleil pour le clair, une lune pour le sombre.
 * Deux boutons poussés (`aria-pressed`) dans un groupe nommé : l'état ne repose jamais sur la couleur seule.
 */
export function BasculeTheme() {
  const { t } = useTranslation();
  const effectif = useThemeEffectif();
  return (
    <div className="bascule" role="group" aria-label={t("commun.theme")}>
      <button
        type="button"
        className="bascule__bouton"
        aria-pressed={effectif === "light"}
        onClick={() => setTheme("light")}
      >
        <Icon name="soleil" size={18} />
        <span className="visually-hidden">{t("commun.theme_light")}</span>
      </button>
      <button
        type="button"
        className="bascule__bouton"
        aria-pressed={effectif === "dark"}
        onClick={() => setTheme("dark")}
      >
        <Icon name="lune" size={18} />
        <span className="visually-hidden">{t("commun.theme_dark")}</span>
      </button>
    </div>
  );
}
