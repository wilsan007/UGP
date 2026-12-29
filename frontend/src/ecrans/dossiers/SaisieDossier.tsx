import { useTranslation } from "react-i18next";

import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { pourSaisie } from "../../shared/money/montant";
import type { Donateur } from "../dons/donnees";
import { useDevises } from "../dons/donnees";
import { optionReference } from "../projets/SaisieProjet";
import type { Dossier } from "./donnees";
import { NATURES } from "./donnees";

const dejaChoisi = (id: string, libelle: string) => ({ texte: libelle, choix: { id, code: id, libelle } });

/** La demande de financement. Elle se corrige jusqu'à la signature ; prêt ou don se décide une fois. */
export function SaisieDossier({ dossier, onEnregistre, onFermer }: { dossier?: Dossier; onEnregistre: (d: Dossier) => void; onFermer: () => void }) {
  const { t, i18n } = useTranslation();
  const { devises } = useDevises();
  const champs: ChampSaisie[] = [
    { nom: "code", etiquette: t("dossier.code"), genre: "texte", obligatoire: true, maximum: 30, aide: t("dossier.code_aide") },
    { nom: "intitule", etiquette: t("dossier.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
    ...(dossier
      ? []
      : [
          {
            nom: "nature",
            etiquette: t("dossier.nature"),
            genre: "choix" as const,
            obligatoire: true,
            choix: NATURES.map((valeur) => ({ valeur, libelle: t(`dossier.nature_${valeur}`) })),
          },
        ]),
    {
      nom: "entite_id",
      etiquette: t("dossier.demandeur"),
      genre: "combo",
      obligatoire: true,
      parcourir: true,
      source: { chemin: "/entites?actif=1", option: optionReference },
    },
    {
      nom: "donateur_id",
      etiquette: t("dossier.bailleur"),
      genre: "combo",
      obligatoire: true,
      parcourir: true,
      aide: t("don.donateur_aide"),
      source: { chemin: "/donateurs?actif=1", option: (d: Donateur) => ({ id: d.id, code: d.code, libelle: d.nom }) },
    },
    {
      nom: "devise",
      etiquette: t("don.devise"),
      genre: "choix",
      obligatoire: true,
      choix: devises.map((d) => ({ valeur: d.code, libelle: `${d.code} — ${d.nom}` })),
    },
    { nom: "montant_demande", etiquette: t("dossier.montant_demande"), genre: "montant", obligatoire: true },
    {
      nom: "besoin_id",
      etiquette: t("dossier.besoin"),
      genre: "combo",
      parcourir: true,
      source: { chemin: "/besoins", option: (b: { id: string; intitule: string }) => ({ id: b.id, code: b.id, libelle: b.intitule }) },
    },
  ];
  return (
    <Formulaire
      titre={dossier ? t("dossier.modifier_titre") : t("dossier.nouveau")}
      chemin={dossier ? `/dossiers/${dossier.id}` : "/dossiers"}
      methode={dossier ? "PATCH" : "POST"}
      avecId={!dossier}
      champs={champs}
      initiales={
        dossier && {
          code: dossier.code,
          intitule: dossier.intitule,
          entite_id: dejaChoisi(dossier.entite_id, dossier.entite_nom),
          donateur_id: dejaChoisi(dossier.donateur_id, dossier.donateur_nom),
          devise: dossier.devise,
          montant_demande: pourSaisie(dossier.montant_demande, i18n.language),
          ...(dossier.besoin_id ? { besoin_id: dejaChoisi(dossier.besoin_id, dossier.besoin_intitule ?? "") } : {}),
        }
      }
      onEnregistre={(reponse) => onEnregistre(reponse as Dossier)}
      onFermer={onFermer}
    />
  );
}
