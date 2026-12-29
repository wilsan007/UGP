import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { aujourdhui } from "../../shared/dates";
import { DepotFichier } from "../../shared/formulaire/DepotFichier";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { pourSaisie } from "../../shared/money/montant";
import { Message } from "../../shared/ui/Message";
import { Squelette } from "../../shared/ui/Squelette";
import type { Piece } from "../documents/Pieces";
import { useDevises } from "../dons/donnees";
import type { Dossier, Genre } from "./donnees";
import { CHEZ, CHEZ_APRES, ETAPES, FIXE_LA_LIMITE, PIECE_DE_L_ETAPE } from "./donnees";

/**
 * Ce qui arrive au dossier. Si l'étape demande une pièce et que le dossier ne l'a pas, on la joint
 * d'abord ; le formulaire s'ouvre ensuite, la pièce déjà choisie.
 */
export function SaisieEvenement({
  dossier,
  genre,
  onEnregistre,
  onFermer,
}: {
  dossier: Dossier;
  genre: Genre;
  onEnregistre: () => void;
  onFermer: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { devises } = useDevises();
  const chemin = `/documents?dossier=${dossier.id}`;
  const { data, error } = useQuery({
    queryKey: ["liste", chemin, "pieces"],
    queryFn: ({ signal }) => appeler<{ lignes: Piece[] }>(chemin, { signal }),
  });
  if (error) return <Message variante="danger">{messageErreur(error, t)}</Message>;
  if (!data) return <Squelette />;

  const attendue = genre === "franchie" ? PIECE_DE_L_ETAPE[dossier.etape] : undefined;
  const pieces = data.lignes.filter((p) => !attendue || p.type === attendue);
  if (attendue && pieces.length === 0) {
    const type = t(`document.type_${attendue}`);
    return (
      <DepotFichier
        titre={t("dossier.joindre_d_abord", { piece: type })}
        types={[{ valeur: attendue, libelle: type }]}
        type={attendue}
        rattachement={{ dossier_id: dossier.id }}
        onEnregistre={() => undefined} // la liste des pièces se relit seule, et le formulaire s'ouvre
        onFermer={onFermer}
      />
    );
  }

  const etape = t(`dossier.etape_${dossier.etape}`);
  const convention = genre === "franchie" && dossier.etape === "signature";
  // Une convention signée ne se renégocie pas : on ne revient qu'à la signature.
  const passees = ETAPES.slice(dossier.signe ? ETAPES.indexOf("signature") : 0, ETAPES.indexOf(dossier.etape));
  const champs: ChampSaisie[] = [
    { nom: "date_evenement", etiquette: t("dossier.date"), genre: "date", obligatoire: true },
    ...(genre === "retour"
      ? [
          {
            nom: "etape",
            etiquette: t("dossier.retour_vers"),
            genre: "choix" as const,
            obligatoire: true,
            choix: passees.map((valeur) => ({ valeur, libelle: t(`dossier.etape_${valeur}`) })),
          },
        ]
      : []),
    ...(convention
      ? ([
          { nom: "montant", etiquette: t("dossier.montant_convention"), genre: "montant", obligatoire: true },
          {
            nom: "devise",
            etiquette: t("don.devise"),
            genre: "choix",
            obligatoire: true,
            choix: devises.map((d) => ({ valeur: d.code, libelle: `${d.code} — ${d.nom}` })),
          },
          { nom: "date_debut", etiquette: t("don.debut"), genre: "date", obligatoire: true },
          { nom: "date_fin", etiquette: t("don.fin"), genre: "date", obligatoire: true },
        ] satisfies ChampSaisie[])
      : []),
    ...(genre === "report" || (genre === "franchie" && FIXE_LA_LIMITE.includes(dossier.etape))
      ? [
          {
            nom: "date_limite",
            etiquette: t(genre === "report" ? "dossier.nouvelle_limite" : convention ? "dossier.limite_vigueur" : "dossier.limite_signature"),
            genre: "date" as const,
            obligatoire: genre === "report",
            ...(genre === "report" ? {} : { aide: t("dossier.limite_aide") }),
          },
        ]
      : []),
    ...(pieces.length > 0
      ? [
          {
            nom: "document_id",
            etiquette: t("dossier.piece"),
            genre: "choix" as const,
            obligatoire: attendue !== undefined,
            ...(attendue ? {} : { libelleVide: t("dossier.sans_piece") }),
            choix: pieces.map((p) => ({ valeur: p.id, libelle: p.nom })),
          },
        ]
      : []),
    ...(genre === "refuse" || genre === "abandonne"
      ? []
      : [
          {
            nom: "chez",
            etiquette: t("dossier.chez_ensuite"),
            genre: "choix" as const,
            obligatoire: true,
            choix: CHEZ.map((valeur) => ({ valeur, libelle: t(`dossier.chez_${valeur}`) })),
          },
        ]),
    { nom: "reference", etiquette: t("dossier.reference"), genre: "texte", maximum: 100 },
    {
      nom: "note",
      etiquette: genre === "franchie" ? t("dossier.note") : t("versement.motif"),
      genre: "paragraphe",
      obligatoire: genre !== "franchie",
      maximum: 2000,
    },
  ];
  return (
    <Formulaire
      titre={t(`dossier.saisie_${genre}`, { etape })}
      {...(convention && dossier.nature === "don" ? { intro: t("dossier.signature_cree_don") } : {})}
      chemin={`/dossiers/${dossier.id}/evenements`}
      avecId
      champs={champs}
      fixe={{
        genre,
        ...(genre === "retour" ? {} : { etape: dossier.etape }),
        ...(genre === "refuse" || genre === "abandonne" ? { chez: "centrale" } : {}),
      }}
      initiales={{
        date_evenement: aujourdhui(),
        chez: genre === "franchie" || genre === "non_requise" ? CHEZ_APRES[dossier.etape] : dossier.chez,
        ...(attendue && pieces.length === 1 ? { document_id: pieces[0]!.id } : {}),
        ...(genre === "retour" && passees.length === 1 ? { etape: passees[0]! } : {}),
        ...(convention ? { montant: pourSaisie(dossier.montant_demande, i18n.language), devise: dossier.devise } : {}),
      }}
      onEnregistre={onEnregistre}
      onFermer={onFermer}
    />
  );
}
