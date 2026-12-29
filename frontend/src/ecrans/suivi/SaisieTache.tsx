import { useTranslation } from "react-i18next";

import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import type { Moment, Tache } from "./donnees";

interface Reference {
  id: string;
  code: string;
  intitule: string;
}
const option = (r: Reference) => ({ id: r.id, code: r.code, libelle: r.intitule });

/** Une tâche d'un projet ou d'un dossier. Sans l'un ni l'autre, on choisit d'abord le projet. */
export function SaisieTache({
  tache,
  projet,
  dossier,
  moments,
  onEnregistre,
  onFermer,
}: {
  tache?: Tache;
  projet?: string | undefined;
  dossier?: string | undefined;
  /** Une condition : ce qu'elle peut bloquer. Fixé à la création. */
  moments?: readonly Moment[] | undefined;
  onEnregistre: (t: Tache) => void;
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const duProjet = tache ? tache.projet_id : projet;
  const champs: ChampSaisie[] = [
    ...(tache || projet || dossier
      ? []
      : [
          {
            nom: "projet_id",
            etiquette: t("tache.projet"),
            genre: "combo" as const,
            obligatoire: true,
            parcourir: true,
            source: { chemin: "/projets", option },
          },
        ]),
    ...(moments && moments.length > 1
      ? [
          {
            nom: "condition",
            etiquette: t("condition.moment"),
            genre: "choix" as const,
            obligatoire: true,
            choix: moments.map((valeur) => ({ valeur, libelle: t(`condition.moment_${valeur}`) })),
          },
        ]
      : []),
    { nom: "intitule", etiquette: t(moments ? "condition.intitule" : "tache.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
    { nom: "piece_attendue", etiquette: t("tache.piece_attendue"), genre: "texte", maximum: 200, aide: t("tache.piece_aide"), videVaut: "" },
    { nom: "responsable", etiquette: t("tache.responsable"), genre: "texte", obligatoire: true, maximum: 200 },
    { nom: "echeance", etiquette: t("tache.echeance"), genre: "date", obligatoire: true },
    ...(duProjet && !moments
      ? [
          {
            nom: "cle_activite",
            etiquette: t("tache.activite"),
            genre: "combo" as const,
            parcourir: true,
            source: { chemin: `/taches/activites?projet=${duProjet}`, option },
          },
        ]
      : []),
  ];
  return (
    <Formulaire
      titre={tache ? t("tache.modifier") : t(moments ? "condition.nouvelle" : "tache.nouvelle")}
      chemin={tache ? `/taches/${tache.id}` : "/taches"}
      methode={tache ? "PATCH" : "POST"}
      avecId={!tache}
      champs={champs}
      {...(tache ? {} : { fixe: { ...(projet ? { projet_id: projet } : {}), ...(dossier ? { dossier_id: dossier } : {}), ...(moments?.length === 1 ? { condition: moments[0]! } : {}) } })}
      initiales={
        tache && {
          intitule: tache.intitule,
          piece_attendue: tache.piece_attendue,
          responsable: tache.responsable,
          echeance: tache.echeance,
          ...(tache.cle_activite
            ? { cle_activite: { texte: tache.activite ?? "", choix: { id: tache.cle_activite, code: tache.cle_activite, libelle: tache.activite ?? "" } } }
            : {}),
        }
      }
      onEnregistre={(reponse) => onEnregistre(reponse as Tache)}
      onFermer={onFermer}
    />
  );
}
