import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../api/erreurs";
import { Bouton } from "../ui/Bouton";
import { Message } from "../ui/Message";
import { Confirmation } from "./Confirmation";
import "../formulaire/formulaire.css";
import "./gabarits.css";

export interface EtapeAssistant {
  cle: string;
  titre: string;
  /** Dit par la page (donc par le serveur) : l'assistant ne le devine jamais. */
  faite: boolean;
  contenu: ReactNode;
  action?: {
    libelle: string;
    /** Lance le traitement, et ne se termine qu'une fois `faite` à jour. Rejette avec le refus. */
    executer(): Promise<unknown>;
    /** Un avertissement à accepter avant de lancer. */
    confirmation?: string;
    /** Peut se relancer une fois l'étape faite (édition, nouveau calcul). */
    refaisable?: boolean;
  };
}

type Cible = "titre" | "suivante" | "action";

/**
 * Un traitement en étapes ordonnées (tri → conversion → brouillard → … → annulation) : une étape ne
 * s'ouvre que si toutes les précédentes sont faites.
 */
export function Assistant({
  titre,
  etapes,
  onFermer,
}: {
  titre: string;
  etapes: EtapeAssistant[];
  onFermer?: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const aFaire = etapes.findIndex((e) => !e.faite);
  /** La dernière étape qui peut s'ouvrir. */
  const limite = aFaire === -1 ? etapes.length - 1 : aFaire;
  const [voulue, definirVoulue] = useState(() => etapes[limite]?.cle ?? "");
  const rang = Math.max(0, Math.min(etapes.findIndex((e) => e.cle === voulue), limite));
  const courante = etapes[rang] as EtapeAssistant;
  // Une annulation en amont ramène pour de bon : refaire l'étape ne fait pas sauter plus loin.
  if (courante.cle !== voulue) definirVoulue(courante.cle);

  const [refus, definirRefus] = useState<string | null>(null);
  const [fait, definirFait] = useState<string | null>(null);
  const [question, definirQuestion] = useState(false);
  const [envoi, definirEnvoi] = useState(false);
  const enCours = useRef(false);
  const zone = useRef<HTMLElement>(null);
  const [cible, definirCible] = useState<{ vers: Cible } | null>(null);

  useEffect(() => {
    if (!cible) return;
    const selecteur = (vers: Cible) => `[data-cible="${vers}"]:not(:disabled)`;
    const element = zone.current?.querySelector(selecteur(cible.vers)) ?? zone.current?.querySelector(selecteur("titre"));
    (element as HTMLElement | null | undefined)?.focus();
  }, [cible]);

  function aller(vers: number) {
    const etape = etapes[vers];
    if (!etape || vers > limite || enCours.current) return;
    definirVoulue(etape.cle);
    definirRefus(null);
    definirFait(null);
    definirQuestion(false);
    definirCible({ vers: "titre" });
  }

  async function executer() {
    const { action, titre: nom } = courante;
    if (!action || enCours.current) return;
    enCours.current = true;
    definirEnvoi(true);
    definirQuestion(false);
    definirRefus(null);
    definirFait(null);
    try {
      await action.executer();
      definirFait(t("assistant.terminee", { etape: nom }));
      definirCible({ vers: "suivante" });
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
      definirCible({ vers: "action" });
    } finally {
      enCours.current = false;
      definirEnvoi(false);
    }
  }

  function auClavier(e: KeyboardEvent) {
    if (e.key !== "Escape" || !onFermer) return;
    e.preventDefault();
    if (!enCours.current && !question) onFermer();
  }

  const action = courante.action;
  const bloquante = etapes[limite]?.titre ?? "";

  return (
    <section ref={zone} className="formulaire assistant" aria-labelledby={`${id}-titre`} onKeyDown={auClavier}>
      <h2 id={`${id}-titre`} className="titre-section">
        {titre}
      </h2>
      <nav aria-label={t("assistant.etapes", { titre })}>
        <ol className="assistant__etapes">
          {etapes.map((e, i) => {
            const verrouillee = i > limite;
            const etat = verrouillee ? "verrouillee" : e.faite ? "faite" : "a_faire";
            return (
              <li key={e.cle}>
                {/* Verrouillée mais atteignable au clavier : on doit pouvoir lire pourquoi. */}
                <button
                  type="button"
                  className="assistant__etape"
                  data-etat={etat}
                  aria-current={i === rang ? "step" : undefined}
                  aria-disabled={verrouillee || undefined}
                  aria-describedby={verrouillee ? `${id}-verrou` : undefined}
                  onClick={() => aller(i)}
                >
                  <span>{`${i + 1}. ${e.titre}`}</span>
                  <span className="assistant__etat">{t(`assistant.${etat}`)}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <p id={`${id}-verrou`} className="visually-hidden">
          {t("assistant.verrou", { etape: bloquante })}
        </p>
      </nav>

      <h3 tabIndex={-1} data-cible="titre">
        {t("assistant.position", { rang: rang + 1, total: etapes.length, etape: courante.titre })}
      </h3>
      <div key={courante.cle}>{courante.contenu}</div>

      {refus && <Message variante="danger">{refus}</Message>}
      {question && action?.confirmation && (
        <Confirmation
          titre={t("assistant.question", { action: action.libelle })}
          message={action.confirmation}
          confirmer={t("assistant.confirmer")}
          renoncer={t("commun.annuler")}
          onConfirmer={() => void executer()}
          onRenoncer={() => {
            definirQuestion(false);
            definirCible({ vers: "action" });
          }}
        />
      )}
      {action && (
        <div className="formulaire__actions">
          <Bouton
            data-cible="action"
            aria-busy={envoi || undefined}
            disabled={courante.faite && !action.refaisable}
            onClick={() => (action.confirmation ? definirQuestion(true) : void executer())}
          >
            {action.libelle}
          </Bouton>
          {courante.faite && !action.refaisable && <span className="champ__aide">{t("assistant.deja_faite")}</span>}
        </div>
      )}
      <div className="formulaire__actions">
        <Bouton variante="secondaire" disabled={rang === 0 || envoi} onClick={() => aller(rang - 1)}>
          {t("assistant.precedente")}
        </Bouton>
        <Bouton
          variante="secondaire"
          data-cible="suivante"
          disabled={rang >= limite || envoi}
          onClick={() => aller(rang + 1)}
        >
          {t("assistant.suivante")}
        </Bouton>
        {onFermer && (
          <Bouton variante="discret" disabled={envoi} onClick={onFermer}>
            {t("commun.fermer")}
          </Bouton>
        )}
        <p role="status" className="formulaire__serie">
          {fait}
        </p>
      </div>
    </section>
  );
}
