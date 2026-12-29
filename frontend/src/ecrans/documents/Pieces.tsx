import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { telechargerFichier } from "../../shared/api/telecharger";
import { DepotFichier } from "../../shared/formulaire/DepotFichier";
import { tailleLisible } from "../../shared/fichier/taille";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import "../../shared/gabarits/detail.css";

/** Les familles, telles que la base les range : une table chacune, avec ses droits (migration 0011). */
export const FAMILLES = ["convention", "bailleur", "partenariat", "ptba", "tdr", "dao", "decaissement", "projet"] as const;

export interface Piece {
  id: string;
  famille?: (typeof FAMILLES)[number];
  type: string;
  nom: string;
  taille: number;
}

/** Les pièces d'un don ou d'un projet : dépôt, recherche, téléchargement. */
export function Pieces({
  filtre,
  rattachement,
  types,
  type,
  ecrit,
  vide,
  parFamille = false,
}: {
  /** Ce qui borne la liste : `don=…` ou `projet=…`. */
  filtre: string;
  rattachement: Record<string, string>;
  /** Ce qui se joint ici. */
  types: readonly string[];
  /** Le type proposé. */
  type: string;
  ecrit: boolean;
  vide: string;
  /** Montrer la famille de chaque pièce, et pouvoir n'en garder qu'une. */
  parFamille?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { zone, ...saisie } = useSaisie<true>();
  const [refus, definirRefus] = useState<string | null>(null);
  const taille = (octets: number) => tailleLisible(octets, i18n.language, t);
  async function telecharger(piece: Piece) {
    definirRefus(null);
    try {
      await telechargerFichier(`/documents/${piece.id}`, piece.nom);
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    }
  }
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {refus && <Message variante="danger">{refus}</Message>}
      {ecrit && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir(true)}>
            {t("depot.titre")}
          </Bouton>
        </div>
      )}
      {saisie.ouverte && (
        <DepotFichier
          titre={t("depot.titre")}
          types={types.map((valeur) => ({ valeur, libelle: t(`document.type_${valeur}`) }))}
          type={type}
          rattachement={rattachement}
          onEnregistre={() => saisie.reussir(t("depot.fait"))}
          onFermer={saisie.fermer}
        />
      )}
      <Grille<Piece>
        legende={t("document.titre")}
        chemin={`/documents?${filtre}`}
        identifiant={(p) => p.id}
        recherche={recherche}
        onRecherche={useChangerRecherche()}
        chercher={t("document.chercher")}
        vide={vide}
        filtres={
          parFamille ? [{ cle: "famille", titre: t("document.famille"), options: FAMILLES.map((valeur) => ({ valeur, libelle: t(`document.famille_${valeur}`) })) }] : undefined
        }
        colonnes={[
          { cle: "nom", titre: t("document.nom"), tri: "croissant", cellule: (p) => p.nom },
          ...(parFamille
            ? [{ cle: "famille", titre: t("document.famille"), tri: "croissant" as const, cellule: (p: Piece) => (p.famille ? t(`document.famille_${p.famille}`) : "") }]
            : []),
          { cle: "type", titre: t("depot.type"), tri: "croissant", cellule: (p) => t(`document.type_${p.type}`) },
          { cle: "taille", titre: t("document.taille"), cellule: (p) => taille(p.taille) },
        ]}
        actions={(p) => (
          <Bouton variante="discret" aria-label={t("document.telecharger_nom", { nom: p.nom })} onClick={() => void telecharger(p)}>
            {t("document.telecharger")}
          </Bouton>
        )}
      />
    </div>
  );
}
