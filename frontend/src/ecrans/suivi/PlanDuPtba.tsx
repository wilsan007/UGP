import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherDate } from "../../shared/dates";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { EtatDeLaTache } from "./EtatDeLaTache";
import { usePlanTaches } from "./donnees";

/**
 * Le plan d'un projet tiré du PTBA, agencé comme le tableau dynamique de Compta : un groupe dépliable par année,
 * une ligne par activité dans l'ordre du plan, avec l'état de sa tâche. Ce qui n'a pas encore de tâche se reprend
 * d'un clic : la tâche reprend l'intitulé, le responsable et la fin du trimestre de l'activité.
 */
export function PlanDuPtba({ projet, ecrit }: { projet: string; ecrit: boolean }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const id = useId();
  const { data: plan } = usePlanTaches(projet);
  const [envoi, definirEnvoi] = useState(false);
  const [fait, definirFait] = useState<string | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);

  async function reprendre() {
    if (envoi) return;
    definirEnvoi(true);
    definirRefus(null);
    definirFait(null);
    try {
      const reponse = await appeler<{ creees: number }>("/taches/ptba", { methode: "POST", corps: { projet_id: projet } });
      definirFait(t("tache.plan_reprises", { count: reponse.creees }));
      void client.invalidateQueries({ queryKey: ["liste"] }); // le plan et le tableau relisent les tâches
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      definirEnvoi(false);
    }
  }

  if (!plan || plan.annees.length === 0) return null; // pas de plan approuvé : rien à agencer
  return (
    <section className="plan" aria-labelledby={`${id}-titre`}>
      <h2 id={`${id}-titre`} className="titre-section">
        {t("tache.plan_titre")}
      </h2>
      <p className="muted">{t("tache.plan_intro")}</p>
      {ecrit && plan.a_reprendre > 0 && (
        <div className="actions">
          <Bouton variante="secondaire" aria-busy={envoi || undefined} onClick={() => void reprendre()}>
            {t("tache.plan_reprendre")}
          </Bouton>
        </div>
      )}
      {fait && <Message variante="succes">{fait}</Message>}
      {refus && <Message variante="danger">{refus}</Message>}
      {plan.annees.map((annee) => (
        <details key={annee.annee} className="plan__annee" open>
          <summary className="plan__resume">
            <span className="plan__nom">{t("tache.plan_annee", { annee: annee.annee, version: annee.version })}</span>{" "}
            <span className="muted">{t("tache.plan_faites", { faites: annee.faites, total: annee.total })}</span>
          </summary>
          <ul className="plan__liste">
            {annee.activites.map((activite) => (
              <li key={activite.cle} className="plan__ligne" data-testid="plan-ligne">
                <span className="plan__code">{activite.code}</span>
                <span className="plan__intitule">{activite.intitule}</span>
                <span className="muted">{activite.responsable}</span>
                <span className="muted">{afficherDate(activite.echeance, i18n.language)}</span>
                {activite.taches.length === 0 ? (
                  <span className="muted">{t("tache.plan_a_reprendre")}</span>
                ) : (
                  activite.taches.map((tache) => (
                    <span key={tache.id} className="plan__tache">
                      <EtatDeLaTache tache={tache} />
                      <Link to="/projets/suivi/$id" params={{ id: tache.id }} className="detail__lien detail__lien--long">
                        {tache.intitule}
                      </Link>
                    </span>
                  ))
                )}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}
