import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherInstant } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Pastille } from "../../shared/ui/Pastille";
import type { FicheDemande, Signature } from "./donnees";
import { attendLeBailleur, cheminDemande } from "./donnees";
import { useSomme } from "./Etats";

const VARIANTES = { fait: "succes", rejet: "alerte", attente: "attention", a_venir: "neutre", sans_objet: "neutre" } as const;
export type EtatEtape = keyof typeof VARIANTES;

/** Où en est chaque étape : faite, rejetée, celle qu'on attend, à venir, ou sans objet si la demande est fermée. */
export function etapes(demande: FicheDemande): { rang: number; libelle: string; etat: EtatEtape; signature: Signature | undefined }[] {
  const attendue = demande.etapes.find((e) => !demande.signatures.some((s) => s.rang === e.rang))?.rang;
  return demande.etapes.map(({ rang, libelle }) => {
    const signature = demande.signatures.find((s) => s.rang === rang);
    const etat = signature ? (signature.approuve ? "fait" : "rejet") : demande.statut !== "en_signature" ? "sans_objet" : rang === attendue ? "attente" : "a_venir";
    return { rang, libelle, etat, signature };
  });
}

/** La frise des signatures, et la signature de la personne connectée quand c'est son tour. */
export function Signatures({ demande }: { demande: FicheDemande }) {
  const { t, i18n } = useTranslation();
  const { zone, ...saisie } = useSaisie<"rejeter">();
  const frise = etapes(demande);
  return (
    <section id="signatures" tabIndex={-1} className="card detail__zone" aria-labelledby="signatures-titre">
      <h2 id="signatures-titre" className="detail__titre">
        {t("signature.titre")}
      </h2>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {frise.length === 0 ? (
          <p className="muted">{t("signature.pas_commencees")}</p>
        ) : (
          <ol className="signatures">
            {frise.map(({ rang, libelle, etat, signature }) => (
              <li key={rang} className="signatures__etape" data-etat={etat}>
                <span className="signatures__rang" aria-hidden="true">
                  {rang}
                </span>
                <div>
                  <p>
                    <strong>{libelle}</strong> <Pastille variante={VARIANTES[etat]}>{t(`signature.etat_${etat}`)}</Pastille>
                  </p>
                  {signature && (
                    <p className="muted">
                      {[signature.nom, signature.fonction, afficherInstant(signature.signe_le, i18n.language)].filter(Boolean).join(", ")}
                    </p>
                  )}
                  {signature?.motif && <p className="signatures__motif">{t("ptba.bandeau_motif", { motif: signature.motif })}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      {demande.a_signer &&
        demande.empreinte &&
        (saisie.ouverte === "rejeter" ? (
          <Formulaire
            titre={t("signature.rejeter_titre")}
            intro={t("signature.rejeter_intro")}
            chemin={`${cheminDemande(demande.id)}/signature`}
            fixe={{ approuve: false, conforme_ptba: false, conforme_convention: false, empreinte: demande.empreinte }}
            champs={[{ nom: "motif", etiquette: t("ptba.motif"), genre: "paragraphe", obligatoire: true, maximum: 500 }]}
            onEnregistre={() => saisie.reussir(t("signature.rejetee"))}
            onFermer={saisie.fermer}
          />
        ) : attendLeBailleur(demande) ? (
          <div className="formulaire" role="group" aria-label={t("signature.votre")}>
            <Message variante="attention">{t("accord.bloque")}</Message>
            <div className="formulaire__actions">
              <Bouton variante="secondaire" onClick={() => saisie.ouvrir("rejeter")}>
                {t("ptba.rejeter")}
              </Bouton>
            </div>
          </div>
        ) : (
          <Signer key={demande.empreinte} demande={demande} empreinte={demande.empreinte} onSignee={() => saisie.reussir(t("signature.signee"))} onRejeter={() => saisie.ouvrir("rejeter")} />
        ))}
    </section>
  );
}

/** Les deux cases ne sont jamais cochées d'avance, et l'empreinte de ce qu'on a lu part avec la signature. */
function Signer({ demande, empreinte, onSignee, onRejeter }: { demande: FicheDemande; empreinte: string; onSignee: () => void; onRejeter: () => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const somme = useSomme(demande);
  const [conformes, definirConformes] = useState({ conforme_ptba: false, conforme_convention: false });
  const [refus, definirRefus] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const occupe = useRef(false);
  async function signer() {
    if (occupe.current) return;
    if (!conformes.conforme_ptba || !conformes.conforme_convention) {
      definirRefus(t("signature.cases"));
      return;
    }
    occupe.current = true;
    definirEnvoi(true);
    definirRefus(null);
    try {
      await appeler(`${cheminDemande(demande.id)}/signature`, { methode: "POST", corps: { approuve: true, ...conformes, motif: "", empreinte } });
      onSignee();
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
      definirConformes({ conforme_ptba: false, conforme_convention: false });
      void client.invalidateQueries({ queryKey: ["liste"] }); // le contenu ou l'étape a pu changer : on relit avant de recocher
      occupe.current = false; // acceptée, elle reste verrouillée jusqu'à ce que la fiche relue retire le bloc
      definirEnvoi(false);
    }
  }
  return (
    <div className="formulaire" role="group" aria-labelledby="signer-titre">
      <h3 id="signer-titre" className="titre-section">
        {t("signature.votre")}
      </h3>
      <p>{t("signature.resume", { montant: somme(demande.montant), beneficiaire: demande.beneficiaire, count: demande.documents.length })}</p>
      <div>
        {(["conforme_ptba", "conforme_convention"] as const).map((nom) => (
          <label key={nom} className="formulaire__case">
            <input type="checkbox" checked={conformes[nom]} onChange={(e) => {
                definirRefus(null);
                definirConformes((c) => ({ ...c, [nom]: e.target.checked }));
              }}
            />
            {t(`signature.${nom}`)}
          </label>
        ))}
      </div>
      {refus && <Message variante="danger">{refus}</Message>}
      <div className="formulaire__actions">
        <Bouton aria-busy={envoi || undefined} onClick={() => void signer()}>
          {t("signature.approuver")}
        </Bouton>
        <Bouton variante="secondaire" onClick={onRejeter}>
          {t("ptba.rejeter")}
        </Bouton>
      </div>
    </div>
  );
}
