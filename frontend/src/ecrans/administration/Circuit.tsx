import { useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { Bouton } from "../../shared/ui/Bouton";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { Message } from "../../shared/ui/Message";
import type { EtapeCircuit } from "./donnees";
import { ROLES_SIGNATAIRES } from "./donnees";

type Saisie = { etape: EtapeCircuit | null } | { supprimer: EtapeCircuit };

/** Les signatures qu'une demande de décaissement recueille, dans l'ordre. Une demande déjà soumise garde les siennes. */
export function Circuit() {
  const { t } = useTranslation();
  const { zone, ...saisie } = useSaisie<Saisie>();
  const [refus, definirRefus] = useState<string | null>(null);
  const ouverte = saisie.ouverte;
  const etape = ouverte && "etape" in ouverte ? ouverte.etape : null;

  function ouvrir(quoi: Saisie) {
    definirRefus(null);
    saisie.ouvrir(quoi);
  }
  async function supprimer(e: EtapeCircuit) {
    try {
      await appeler(`/circuit/${e.id}`, { methode: "DELETE" });
      saisie.reussir(t("circuit.supprimee", { nom: e.libelle }));
    } catch (erreur) {
      saisie.fermer();
      definirRefus(messageErreur(erreur, t));
    }
  }

  const champs: ChampSaisie[] = [
    { nom: "rang", etiquette: t("circuit.rang"), genre: "entier", obligatoire: true, aide: t("circuit.rang_aide") },
    { nom: "libelle", etiquette: t("circuit.libelle"), genre: "texte", obligatoire: true, maximum: 200 },
    { nom: "cote", etiquette: t("circuit.cote"), genre: "choix", obligatoire: true, choix: (["entite", "centrale"] as const).map((c) => ({ valeur: c, libelle: t(`circuit.cote_${c}`) })) },
    { nom: "role", etiquette: t("circuit.role"), genre: "choix", obligatoire: true, choix: ROLES_SIGNATAIRES.map((r) => ({ valeur: r, libelle: t(`role.${r}`) })) },
  ];
  return (
    <>
      <p className="muted">{t("circuit.intro")}</p>
      <div className="actions">
        <Bouton onClick={() => ouvrir({ etape: null })}>{t("circuit.nouvelle")}</Bouton>
      </div>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {refus && <Message variante="danger">{refus}</Message>}
        {ouverte && "etape" in ouverte && (
          <Formulaire
            key={etape?.id ?? "nouvelle"}
            titre={etape ? t("circuit.modifier", { nom: etape.libelle }) : t("circuit.nouvelle")}
            chemin={etape ? `/circuit/${etape.id}` : "/circuit"}
            methode={etape ? "PATCH" : "POST"}
            avecId={!etape}
            champs={champs}
            initiales={etape ? { rang: String(etape.rang), libelle: etape.libelle, cote: etape.cote, role: etape.role } : {}}
            onEnregistre={(e) => saisie.reussir(t("commun.enregistre", { element: (e as EtapeCircuit).libelle }))}
            onFermer={saisie.fermer}
          />
        )}
        {ouverte && "supprimer" in ouverte && (
          <Confirmation
            titre={t("circuit.supprimer_question", { nom: ouverte.supprimer.libelle })}
            message={t("circuit.supprimer_effet")}
            confirmer={t("circuit.supprimer")}
            renoncer={t("don.renoncer")}
            onConfirmer={() => void supprimer(ouverte.supprimer)}
            onRenoncer={saisie.fermer}
          />
        )}
      </div>
      <section className="card">
        <Tableau<EtapeCircuit>
          legende={t("admin.circuit")}
          chemin="/circuit"
          vide={t("circuit.vide")}
          colonnes={[
            { cle: "rang", titre: t("circuit.rang"), cellule: (e) => e.rang },
            { cle: "libelle", titre: t("circuit.libelle"), cellule: (e) => e.libelle },
            { cle: "cote", titre: t("circuit.cote"), cellule: (e) => t(`circuit.cote_${e.cote}`) },
            { cle: "role", titre: t("circuit.role"), cellule: (e) => t(`role.${e.role}`) },
          ]}
          actions={(e) => (
            <>
              <Bouton variante="discret" aria-label={t("circuit.modifier", { nom: e.libelle })} onClick={() => ouvrir({ etape: e })}>
                {t("commun.modifier")}
              </Bouton>
              <Bouton variante="discret" aria-label={t("circuit.supprimer_de", { nom: e.libelle })} onClick={() => ouvrir({ supprimer: e })}>
                {t("circuit.supprimer")}
              </Bouton>
            </>
          )}
        />
      </section>
    </>
  );
}
