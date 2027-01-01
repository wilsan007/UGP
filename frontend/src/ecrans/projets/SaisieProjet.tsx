import { useTranslation } from "react-i18next";

import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import type { Projet } from "./donnees";
import { ETAPES } from "./donnees";

/** Un référentiel : domaine ou entité. */
export interface Reference {
  id: string;
  code: string;
  nom: string;
}
export const optionReference = (r: Reference) => ({ id: r.id, code: r.code, libelle: r.nom });

/** La saisie d'un projet. Changer son ministère est un geste à part : il emporte tout ce qui en dépend. */
export function SaisieProjet({
  projet,
  onEnregistre,
  onFermer,
}: {
  projet?: Projet;
  onEnregistre: (projet: Projet) => void;
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const champs: ChampSaisie[] = [
    { nom: "code", etiquette: t("projet.code"), genre: "texte", maximum: 30, aide: t("projet.code_aide") },
    { nom: "intitule", etiquette: t("projet.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
    ...(projet
      ? []
      : [
          {
            nom: "entite_id",
            etiquette: t("projet.entite"),
            genre: "combo" as const,
            obligatoire: true,
            parcourir: true,
            source: { chemin: "/entites?actif=1", option: optionReference },
          },
        ]),
    {
      nom: "domaine_id",
      etiquette: t("projet.domaine"),
      genre: "combo",
      obligatoire: true,
      parcourir: true,
      source: { chemin: "/domaines?actif=1", option: optionReference },
    },
    { nom: "responsable", etiquette: t("projet.responsable"), genre: "texte", obligatoire: true, maximum: 200 },
    { nom: "date_debut", etiquette: t("projet.debut"), genre: "date", obligatoire: true },
    { nom: "date_fin", etiquette: t("projet.fin"), genre: "date", obligatoire: true },
    {
      nom: "etape",
      etiquette: t("projet.etape"),
      genre: "choix",
      obligatoire: true,
      choix: ETAPES.map((valeur) => ({ valeur, libelle: t(`projet.etape_${valeur}`) })),
    },
    // Un projet nouveau passe par sa mise en place ; un projet ancien peut arriver déjà en exécution.
    ...(projet ? [] : [{ nom: "reprise_motif", etiquette: t("projet.reprise"), genre: "texte" as const, maximum: 500, aide: t("projet.reprise_aide") }]),
    { nom: "description", etiquette: t("projet.description"), genre: "paragraphe", maximum: 2000, videVaut: "" },
  ];
  return (
    <Formulaire
      titre={projet ? t("projet.modifier_titre") : t("projet.nouveau")}
      chemin={projet ? `/projets/${projet.id}` : "/projets"}
      methode={projet ? "PATCH" : "POST"}
      avecId={!projet}
      champs={champs}
      initiales={
        projet
          ? {
              code: projet.code,
              intitule: projet.intitule,
              domaine_id: { texte: projet.domaine_nom, choix: { id: projet.domaine_id, code: projet.domaine_id, libelle: projet.domaine_nom } },
              responsable: projet.responsable,
              date_debut: projet.date_debut,
              date_fin: projet.date_fin,
              etape: projet.etape,
              description: projet.description,
            }
          : { etape: "identification" }
      }
      onEnregistre={(reponse) => onEnregistre(reponse as Projet)}
      onFermer={onFermer}
    />
  );
}
