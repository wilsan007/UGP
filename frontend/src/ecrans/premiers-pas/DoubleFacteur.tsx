import { useQuery } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ErreurApi } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import "../../shared/formulaire/formulaire.css";
import { confirmerDoubleFacteur, creerCodesSecours, preparerDoubleFacteur } from "../../shared/session/api";
import { Bouton } from "../../shared/ui/Bouton";
import { Champ } from "../../shared/ui/Champ";
import { Chargement } from "../../shared/ui/Chargement";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { QrCode } from "../../shared/ui/QrCode";
import { CodesSecours } from "../compte/CodesSecours";
import { useSuite } from "./suite";

/** « JBSWY3DPEHPK » → « JBSW Y3DP EHPK » : plus facile à recopier. */
const parQuatre = (cle: string) => cle.replace(/(.{4})(?=.)/g, "$1 ");

/** Activer le code à usage unique, puis noter les codes de secours. */
export function DoubleFacteur() {
  const { t } = useTranslation();
  const [active, definirActive] = useState(false);
  return (
    <div className="etroite">
      <PageEntete
        titre={active ? t("codes.titre") : t("premiers_pas.code_titre")}
        intro={active ? t("codes.intro") : t("premiers_pas.code_intro")}
      />
      {active ? <Secours /> : <Activation onActive={() => definirActive(true)} />}
    </div>
  );
}

function Activation({ onActive }: { onActive: () => void }) {
  const { t } = useTranslation();
  const [code, definirCode] = useState("");
  const [erreur, definirErreur] = useState<string | null>(null);
  const [echec, definirEchec] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  // Chaque demande remplace le secret précédent : une seule, oubliée dès que l'on quitte la page.
  const secret = useQuery({
    queryKey: ["double-facteur"],
    queryFn: preparerDoubleFacteur,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });

  async function confirmer(evenement: FormEvent) {
    evenement.preventDefault();
    if (envoi) return;
    definirEchec(null);
    const saisi = code.replace(/\s/g, "");
    definirErreur(saisi ? null : t("connexion.code_requis"));
    if (!saisi) return champ.current?.focus();
    definirEnvoi(true);
    try {
      await confirmerDoubleFacteur(saisi);
      onActive();
    } catch (refus) {
      if (refus instanceof ErreurApi && refus.champ === "code") {
        definirErreur(t("premiers_pas.code_refuse"));
        definirCode("");
        champ.current?.focus();
      } else definirEchec(messageErreur(refus, t));
    } finally {
      definirEnvoi(false);
    }
  }

  if (secret.isPending) return <Chargement />;
  if (secret.error) {
    const deja = secret.error instanceof ErreurApi && secret.error.code === "DEJA_EXISTANT";
    return (
      <>
        <Message variante="danger">{deja ? t("premiers_pas.code_deja_active") : messageErreur(secret.error, t)}</Message>
        {!deja && (
          <div>
            <Bouton onClick={() => void secret.refetch()}>{t("commun.reessayer")}</Bouton>
          </div>
        )}
      </>
    );
  }
  const cle = new URL(secret.data).searchParams.get("secret") ?? "";
  return (
    <form className="formulaire" onSubmit={(e) => void confirmer(e)} noValidate>
      {echec && <Message variante="danger">{echec}</Message>}
      <p>{t("premiers_pas.code_scanner")}</p>
      <QrCode contenu={secret.data} legende={t("premiers_pas.code_qr")} />
      <div>
        <p className="muted">{t("premiers_pas.code_cle")}</p>
        <p className="code cle">{parQuatre(cle)}</p>
        <p>
          <a href={secret.data}>{t("premiers_pas.code_lien")}</a>
        </p>
      </div>
      <Champ
        ref={champ}
        etiquette={t("premiers_pas.code_champ")}
        value={code}
        onChange={(e) => definirCode(e.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        {...(erreur ? { erreur } : {})}
      />
      <div className="formulaire__actions">
        <Bouton type="submit" chargement={envoi}>
          {t("premiers_pas.code_activer")}
        </Bouton>
      </div>
    </form>
  );
}

function Secours() {
  const { t } = useTranslation();
  const suite = useSuite();
  const [echec, definirEchec] = useState<string | null>(null);
  const codes = useQuery({
    queryKey: ["codes-secours"],
    queryFn: creerCodesSecours,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  return (
    <section className="card" aria-label={t("codes.titre")}>
      {codes.isPending && <Chargement />}
      {codes.error && (
        <>
          <Message variante="danger">{messageErreur(codes.error, t)}</Message>
          <div>
            <Bouton variante="secondaire" onClick={() => void codes.refetch()}>
              {t("commun.reessayer")}
            </Bouton>
          </div>
        </>
      )}
      {codes.data && <CodesSecours codes={codes.data} />}
      {echec && <Message variante="danger">{echec}</Message>}
      {!codes.isPending && (
        <div className="actions">
          <Bouton onClick={() => void suite().catch((e: unknown) => definirEchec(messageErreur(e, t)))}>
            {codes.data ? t("codes.notes") : t("codes.plus_tard")}
          </Bouton>
        </div>
      )}
    </section>
  );
}
