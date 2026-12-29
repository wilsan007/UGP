import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { messageErreur } from "../../shared/api/erreurs";
import { telechargerFichier } from "../../shared/api/telecharger";
import { DepotFichier } from "../../shared/formulaire/DepotFichier";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import "../../shared/gabarits/detail.css";

export interface Piece {
  id: string;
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
}) {
  const { t, i18n } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { zone, ...saisie } = useSaisie<true>();
  const [refus, definirRefus] = useState<string | null>(null);
  const taille = (octets: number) => {
    const mo = octets >= 1024 * 1024;
    const nombre = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: mo ? 1 : 0 });
    return t(mo ? "depot.mo" : "depot.ko", { nombre: nombre.format(mo ? octets / 1024 / 1024 : Math.max(1, octets / 1024)) });
  };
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
        colonnes={[
          { cle: "nom", titre: t("document.nom"), tri: "croissant", cellule: (p) => p.nom },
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
