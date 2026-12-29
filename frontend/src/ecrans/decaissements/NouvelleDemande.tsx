import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { aujourdhui } from "../../shared/dates";
import { Combo } from "../../shared/formulaire/Combo";
import type { SaisieCombo } from "../../shared/formulaire/Combo";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { Assistant } from "../../shared/gabarits/Assistant";
import { Info } from "../../shared/gabarits/ChargerFiche";
import "../../shared/gabarits/detail.css";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import type { Activite, Ptba } from "../ptba/donnees";
import { useDetail } from "../ptba/donnees";
import { useTrimestres } from "../ptba/Etats";
import type { Demande } from "./donnees";
import { useChampsDemande } from "./champs";
import { useSomme } from "./Etats";
import "./decaissements.css";

/** Une demande qui n'existe pas encore : l'activité, puis ce qu'on paie. Enregistrée, elle continue sur sa fiche. */
export function NouvelleDemande() {
  const { t } = useTranslation();
  const naviguer = useNavigate();
  const [plan, definirPlan] = useState<SaisieCombo>({ texte: "", choix: null });
  const [activite, definirActivite] = useState<Activite | null>(null);
  const champs = useChampsDemande(activite?.devise ?? "");
  return (
    <>
      <Link to="/decaissements" className="detail__retour">
        {t("decaissement.retour")}
      </Link>
      <PageEntete titre={t("decaissement.nouveau")} />
      <Assistant
        titre={t("decaissement.preparer")}
        etapes={[
          {
            cle: "activite",
            titre: t("decaissement.etape_activite"),
            faite: activite !== null,
            contenu: (
              <div className="detail__zone">
                <div className="formulaire__champs">
                  <Combo
                    etiquette={t("decaissement.plan")}
                    aide={t("decaissement.plan_aide")}
                    parcourir
                    source={{
                      chemin: "/ptba?payables=1",
                      option: (p: Ptba) => ({ id: p.id, code: p.projet_code, libelle: `${p.projet_intitule} (${p.annee})` }),
                    }}
                    valeur={plan}
                    onChange={(v) => {
                      definirPlan(v);
                      if (v.choix?.id !== plan.choix?.id) definirActivite(null);
                    }}
                  />
                  {plan.choix?.id && <ChoixActivite plan={plan.choix.id} choisie={activite} onChoisir={definirActivite} />}
                </div>
                {activite && <ResumeActivite activite={activite} />}
              </div>
            ),
          },
          {
            cle: "paiement",
            titre: t("decaissement.etape_paiement"),
            faite: false,
            contenu: activite && (
              <Formulaire
                titre={activite.intitule}
                intro={t("decaissement.pieces_ensuite")}
                chemin="/decaissements"
                avecId
                fixe={{ activite_id: activite.id }}
                champs={champs}
                initiales={{ date_operation: aujourdhui() }}
                onEnregistre={(reponse) => void naviguer({ to: "/decaissements/$id", params: { id: (reponse as Demande).id }, replace: true })}
                onFermer={() => void naviguer({ to: "/decaissements" })}
              />
            ),
          },
          { cle: "controles", titre: t("decaissement.etape_controles"), faite: false, contenu: null },
        ]}
      />
    </>
  );
}

function ChoixActivite({ plan, choisie, onChoisir }: { plan: string; choisie: Activite | null; onChoisir: (activite: Activite | null) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const { data, error } = useDetail(plan);
  if (error) return <Message variante="danger">{messageErreur(error, t)}</Message>;
  return (
    <div className="champ">
      <label className="champ__etiquette" htmlFor={id}>
        {t("activite.intitule")}
      </label>
      <select
        id={id}
        className="champ__saisie"
        value={choisie?.id ?? ""}
        onChange={(e) => onChoisir(data?.activites.find((a) => a.id === e.target.value) ?? null)}
      >
        <option value="">{t(data ? "saisie.a_choisir" : "commun.chargement")}</option>
        {data?.activites.map((a) => (
          <option key={a.id} value={a.id}>
            {t("decaissement.option_activite", { numero: a.numero, intitule: a.intitule })}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Ce qu'il faut savoir de l'activité avant de demander un paiement. */
function ResumeActivite({ activite }: { activite: Activite }) {
  const { t } = useTranslation();
  const somme = useSomme(activite);
  const trimestres = useTrimestres();
  return (
    <dl className="detail__infos">
      <Info nom={t("financement.don")}>{activite.don_code}</Info>
      <Info nom={t("activite.trimestre")}>{trimestres(activite.trimestre_debut, activite.trimestre_fin)}</Info>
      <Info nom={t("activite.budget")}>{somme(activite.budget)}</Info>
      <Info nom={t("activite.reste")}>{somme(activite.reste)}</Info>
    </dl>
  );
}
