import type { ComponentProps } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Champ } from "./Champ";

/** Un mot de passe, que l'on peut relire avant de l'envoyer. */
export function ChampMotDePasse(props: Omit<ComponentProps<typeof Champ>, "type">) {
  const { t } = useTranslation();
  const [visible, definirVisible] = useState(false);
  return (
    <div className="mot-de-passe">
      <Champ {...props} type={visible ? "text" : "password"} autoCapitalize="none" spellCheck={false} />
      <button
        type="button"
        className="ghost"
        aria-pressed={visible}
        aria-label={t("mot_de_passe.afficher_de", { champ: props.etiquette })}
        onClick={() => definirVisible((v) => !v)}
      >
        {visible ? t("mot_de_passe.masquer") : t("mot_de_passe.afficher")}
      </button>
    </div>
  );
}
