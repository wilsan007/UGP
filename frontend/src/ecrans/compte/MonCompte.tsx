import { useState } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { creerCodesSecours } from "../../shared/session/api";
import { avecCode } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import { Bouton } from "../../shared/ui/Bouton";
import { Carte } from "../../shared/ui/Carte";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { CodesSecours } from "./CodesSecours";
import { FormulaireMotDePasse } from "./FormulaireMotDePasse";

export function MonCompte() {
  const { t } = useTranslation();
  const { data: moi } = useMoi();
  const [change, definirChange] = useState(false);
  const [codes, definirCodes] = useState<string[] | null>(null);
  const [echec, definirEchec] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  if (!moi) return null;

  async function renouveler() {
    definirEchec(null);
    definirEnvoi(true);
    try {
      definirCodes(await creerCodesSecours());
    } catch (erreur) {
      definirEchec(messageErreur(erreur, t));
    } finally {
      definirEnvoi(false);
    }
  }

  return (
    <>
      <PageEntete titre={t("compte.titre")} intro={[...new Set([moi.nom, moi.fonction, t(`role.${moi.role}`), moi.organisation])].filter(Boolean).join(" · ")} />
      <div className="grid">
        <Carte titre={t("mot_de_passe.titre")}>
          <div className="stack">
            <p className="muted">{t("mot_de_passe.intro")}</p>
            {change && <Message variante="succes">{t("mot_de_passe.fait")}</Message>}
            <FormulaireMotDePasse onChange={() => definirChange(true)} />
          </div>
        </Carte>
        {avecCode(moi) && (
          <Carte titre={t("codes.titre")}>
            <div className="stack">
              <p className="muted">{t("codes.intro")}</p>
              {echec && <Message variante="danger">{echec}</Message>}
              {codes ? (
                <CodesSecours codes={codes} />
              ) : (
                <Bouton variante="secondaire" chargement={envoi} onClick={() => void renouveler()}>
                  {t("codes.creer")}
                </Bouton>
              )}
            </div>
          </Carte>
        )}
      </div>
    </>
  );
}
