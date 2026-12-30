import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { Bouton } from "../../shared/ui/Bouton";
import type { ActionTache, Tache } from "./donnees";
import { fermee } from "./donnees";

/**
 * Les étapes franchies par une tâche : ouverte, échangée, pièce déposée. Elles sont lues dans la tâche —
 * un échange noté, une pièce au dossier — et ne se cochent donc pas.
 */
export function CircuitDeLaTache({ tache }: { tache: Pick<Tache, "circuit"> }) {
  const { t } = useTranslation();
  return (
    <ul className="circuit" aria-label={t("tache.circuit")}>
      {tache.circuit.map((etape) => (
        <li key={etape.cle} className="circuit__etape">
          <input
            type="checkbox"
            checked={etape.fait}
            disabled
            readOnly
            aria-label={t("tache.circuit_etape", {
              etape: t(`tache.circuit_${etape.cle}`),
              etat: t(etape.fait ? "tache.etape_franchie" : "tache.etape_a_franchir"),
            })}
          />
          <span>{t(`tache.circuit_${etape.cle}`)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Les actions libres d'une tâche, comme celles de Compta : on les ajoute, on les coche tant que la tâche est
 * ouverte ; leur poids donne l'avancement. Elles ne terminent rien : seule la pièce déposée fait la tâche faite.
 */
export function ActionsDeLaTache({ tache, ecrit, retirable = false }: { tache: Tache; ecrit: boolean; retirable?: boolean }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [envoi, definirEnvoi] = useState<string | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);
  const modifiable = ecrit && !fermee(tache);

  async function geste(chemin: string, methode: "PATCH" | "DELETE", corps?: Record<string, unknown>) {
    definirRefus(null);
    try {
      await appeler(chemin, corps === undefined ? { methode } : { methode, corps });
      void client.invalidateQueries({ queryKey: ["liste"] }); // la tâche, son avancement et le tableau se relisent
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      definirEnvoi(null);
    }
  }

  async function cocher(action: ActionTache, faite: boolean) {
    definirEnvoi(action.id);
    await geste(`/taches/${tache.id}/actions/${action.id}`, "PATCH", { faite });
  }

  async function retirer(action: ActionTache) {
    definirEnvoi(action.id);
    await geste(`/taches/${tache.id}/actions/${action.id}`, "DELETE");
  }

  return (
    <div className="suivi__actions">
      <CircuitDeLaTache tache={tache} />
      {tache.actions.length > 0 && (
        <ul className="actions-tache" aria-label={t("tache.actions_libres")}>
          {tache.actions.map((action) => (
            <li key={action.id} className="actions-tache__ligne">
              <label className="actions-tache__case">
                <input
                  type="checkbox"
                  checked={action.faite}
                  disabled={!modifiable || envoi === action.id}
                  onChange={(evenement) => void cocher(action, evenement.target.checked)}
                />
                <span className={action.faite ? "actions-tache__intitule actions-tache__intitule--faite" : "actions-tache__intitule"}>
                  {action.intitule}
                </span>
              </label>
              {action.poids < 100 && <span className="muted">{t("tache.action_poids", { poids: action.poids })}</span>}
              {retirable && modifiable && (
                <Bouton
                  variante="discret"
                  aria-label={t("tache.action_retirer", { intitule: action.intitule })}
                  disabled={envoi !== null}
                  onClick={() => void retirer(action)}
                >
                  {t("tache.action_retirer_bouton")}
                </Bouton>
              )}
            </li>
          ))}
        </ul>
      )}
      {tache.actions.length === 0 && retirable && <span className="muted">{t("tache.actions_vide")}</span>}
      {refus && <span role="alert">{refus}</span>}
    </div>
  );
}

/** L'avancement d'une tâche : la part de ses actions faites, pondérée par leur poids. Vide sans action. */
export function AvancementDeLaTache({ tache }: { tache: Pick<Tache, "avancement"> }) {
  const { t } = useTranslation();
  if (tache.avancement === null) return <span className="muted">{t("tache.sans_action")}</span>;
  return (
    <span className="avancement">
      <span className="avancement__jauge" aria-hidden="true">
        <span className="avancement__part" style={{ inlineSize: `${tache.avancement}%` }} />
      </span>
      <span className="avancement__valeur">{t("tache.avancement_valeur", { valeur: tache.avancement })}</span>
    </span>
  );
}
