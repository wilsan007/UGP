import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";

/** Les dix codes, montrés cette seule fois. Ils ne sont gardés nulle part dans le navigateur. */
export function CodesSecours({ codes }: { codes: string[] }) {
  const { t } = useTranslation();
  const [copie, definirCopie] = useState<"faite" | "refusee" | null>(null);
  // Le bouton pressé vient de disparaître : sans cela, le curseur du clavier serait perdu.
  const liste = useRef<HTMLUListElement>(null);
  useEffect(() => liste.current?.focus(), []);
  async function copier() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      definirCopie("faite");
    } catch {
      definirCopie("refusee"); // le navigateur l'interdit : les codes restent lisibles à l'écran
    }
  }
  return (
    <>
      <Message variante="attention">{t("codes.avis")}</Message>
      <ul ref={liste} tabIndex={-1} className="codes" aria-label={t("codes.titre")}>
        {codes.map((code) => (
          <li key={code} className="code">
            {code}
          </li>
        ))}
      </ul>
      <div className="actions">
        <Bouton variante="secondaire" onClick={() => void copier()}>
          {t("codes.copier")}
        </Bouton>
        <span role="status">{copie && t(`codes.copie_${copie}`)}</span>
      </div>
    </>
  );
}
