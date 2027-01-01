import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { pourSaisie } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import type { Don, Donateur } from "./donnees";
import { useDevises } from "./donnees";

/** La saisie d'un don, nouveau ou encore en brouillon : ensuite, seul un avenant le modifie. */
export function SaisieDon({ don, onEnregistre, onFermer }: { don?: Don; onEnregistre: (don: Don) => void; onFermer: () => void }) {
  const { t, i18n } = useTranslation();
  const { devises, error, refetch } = useDevises();
  // Sans les devises, le formulaire ne pourrait pas aboutir : on le dit au lieu d'offrir une liste vide.
  if (error) {
    return (
      <>
        <Message variante="danger">{messageErreur(error, t)}</Message>
        <div>
          <Bouton variante="secondaire" onClick={() => void refetch()}>
            {t("commun.reessayer")}
          </Bouton>
        </div>
      </>
    );
  }
  // Un don né d'un dossier a les valeurs de sa convention : elles se corrigent dans le dossier.
  const duDossier = !!don?.dossier_id;
  const champs: ChampSaisie[] = [
    { nom: "code", etiquette: t("don.code"), genre: "texte", maximum: 30, aide: t("don.code_aide") },
    { nom: "intitule", etiquette: t("don.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
    ...(duDossier
      ? []
      : ([
          {
            nom: "sans_dossier_motif",
            etiquette: t("don.sans_dossier"),
            genre: "texte",
            obligatoire: true,
            maximum: 500,
            aide: t("don.sans_dossier_aide"),
          },
          {
            nom: "donateur_id",
            etiquette: t("don.donateur"),
            genre: "combo",
            obligatoire: true,
            parcourir: true,
            aide: t("don.donateur_aide"),
            source: { chemin: "/donateurs?actif=1", option: (d: Donateur) => ({ id: d.id, code: d.code, libelle: d.nom }) },
          },
          {
            nom: "nature",
            etiquette: t("don.nature"),
            genre: "choix",
            obligatoire: true,
            choix: (["financier", "en_nature"] as const).map((valeur) => ({ valeur, libelle: t(`don.nature_${valeur}`) })),
          },
          {
            nom: "devise",
            etiquette: t("don.devise"),
            genre: "choix",
            obligatoire: true,
            choix: devises.map((d) => ({ valeur: d.code, libelle: `${d.code} — ${d.nom}` })),
          },
          { nom: "montant_initial", etiquette: t("don.montant"), genre: "montant", obligatoire: true },
          { nom: "date_signature", etiquette: t("don.signature"), genre: "date", aide: t("don.signature_aide") },
          { nom: "date_debut", etiquette: t("don.debut"), genre: "date", obligatoire: true },
          { nom: "date_fin", etiquette: t("don.fin"), genre: "date", obligatoire: true },
        ] satisfies ChampSaisie[])),
    { nom: "ugp", etiquette: t("don.ugp"), genre: "texte", maximum: 200, videVaut: "" },
    { nom: "agence_execution", etiquette: t("don.agence_execution"), genre: "texte", maximum: 200, videVaut: "" },
  ];
  return (
    <Formulaire
      titre={don ? t("don.modifier_titre") : t("don.nouveau")}
      chemin={don ? `/dons/${don.id}` : "/dons"}
      methode={don ? "PATCH" : "POST"}
      avecId={!don}
      champs={champs}
      initiales={
        don
          ? {
              code: don.code,
              intitule: don.intitule,
              sans_dossier_motif: don.sans_dossier_motif,
              // Le libellé seul : l'identifiant technique ne s'écrit jamais à l'écran.
              donateur_id: { texte: don.donateur_nom, choix: { id: don.donateur_id, code: don.donateur_id, libelle: don.donateur_nom } },
              nature: don.nature,
              devise: don.devise,
              montant_initial: pourSaisie(don.montant_initial, i18n.language),
              date_signature: don.date_signature ?? "",
              date_debut: don.date_debut,
              date_fin: don.date_fin,
              ugp: don.ugp,
              agence_execution: don.agence_execution,
            }
          : { nature: "financier" }
      }
      onEnregistre={(reponse) => onEnregistre(reponse as Don)}
      onFermer={onFermer}
    />
  );
}
