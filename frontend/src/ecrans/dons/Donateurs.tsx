import { Link, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { ColonneGrille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { aRole } from "../../shared/session/droits";
import { useMoi } from "../../shared/session/moi";
import { ImportTableur } from "../../shared/tableur/ImportTableur";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { Pastille } from "../../shared/ui/Pastille";
import type { Donateur } from "./donnees";
import "../../shared/gabarits/detail.css";

const TYPES = ["bilateral", "multilateral", "fondation", "ong", "prive", "autre"] as const;

/** Les donateurs : ils se créent avant leur premier don, et se désactivent au lieu de se supprimer. */
export function Donateurs() {
  const { t } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { data: moi } = useMoi();
  // Un référentiel : l'administrateur le tient aussi.
  const ecrit = !!moi && moi.centrale && aRole(moi, "administrateur", "gestionnaire");
  const { zone, ...saisie } = useSaisie<{ donateur?: Donateur }>();
  const donateur = saisie.ouverte?.donateur;
  const [importe, definirImporte] = useState(false);
  const type = (valeur: string) => t(`donateur.type_${valeur}`);
  const champs: ChampSaisie[] = [
    { nom: "code", etiquette: t("donateur.code"), genre: "texte", obligatoire: true, maximum: 30 },
    { nom: "nom", etiquette: t("donateur.nom"), genre: "texte", obligatoire: true, maximum: 200 },
    {
      nom: "type",
      etiquette: t("donateur.type"),
      genre: "choix",
      obligatoire: true,
      choix: TYPES.map((valeur) => ({ valeur, libelle: type(valeur) })),
    },
    { nom: "pays", etiquette: t("donateur.pays"), genre: "texte", maximum: 2, aide: t("donateur.pays_aide") },
    { nom: "contact", etiquette: t("donateur.contact"), genre: "texte", maximum: 200, videVaut: "" },
    { nom: "actif", etiquette: t("donateur.actif_aide"), genre: "booleen" },
  ];
  const colonnes: ColonneGrille<Donateur>[] = [
    { cle: "code", titre: t("donateur.code"), tri: "croissant", cellule: (d) => d.code },
    { cle: "nom", titre: t("donateur.nom"), tri: "croissant", cellule: (d) => d.nom },
    { cle: "type", titre: t("donateur.type"), tri: "croissant", cellule: (d) => type(d.type) },
    { cle: "pays", titre: t("donateur.pays"), cellule: (d) => d.pays ?? t("commun.non_renseigne") },
    { cle: "contact", titre: t("donateur.contact"), cellule: (d) => d.contact || t("commun.non_renseigne") },
    { cle: "actif", titre: t("don.etat"), cellule: (d) => <Pastille>{d.actif ? t("donateur.actif") : t("donateur.inactif")}</Pastille> },
  ];
  return (
    <>
      <Link to="/dons" activeOptions={{ exact: true }} className="detail__retour">
        {t("don.retour")}
      </Link>
      <PageEntete titre={t("donateur.titre")}>
        {ecrit && (
          <div className="page-tools">
            <Bouton variante="secondaire" aria-expanded={importe} onClick={() => definirImporte(true)}>
              {t("import.bouton")}
            </Bouton>
            <Bouton onClick={() => saisie.ouvrir({})}>{t("donateur.nouveau")}</Bouton>
          </div>
        )}
      </PageEntete>
      {importe && <ImportTableur genre="donateurs" onFermer={() => definirImporte(false)} />}
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {saisie.ouverte && (
          <Formulaire
            key={donateur?.id ?? "nouveau"}
            titre={donateur ? t("donateur.modifier", { nom: donateur.nom }) : t("donateur.nouveau")}
            chemin={donateur ? `/donateurs/${donateur.id}` : "/donateurs"}
            methode={donateur ? "PATCH" : "POST"}
            avecId={!donateur}
            champs={champs}
            initiales={donateur ? { ...donateur, pays: donateur.pays ?? "" } : { actif: true }}
            onEnregistre={(d) => saisie.reussir(t("commun.enregistre", { element: (d as Donateur).nom }))}
            onFermer={saisie.fermer}
          />
        )}
      </div>
      <section className="card">
        <Grille
          legende={t("donateur.titre")}
          chemin="/donateurs"
          colonnes={colonnes}
          identifiant={(d) => d.id}
          recherche={recherche}
          onRecherche={useChangerRecherche()}
          chercher={t("donateur.chercher")}
          filtres={[
            { cle: "type", titre: t("donateur.type"), options: TYPES.map((valeur) => ({ valeur, libelle: type(valeur) })) },
            {
              cle: "actif",
              titre: t("donateur.actif"),
              options: [
                { valeur: "true", libelle: t("liste.oui") },
                { valeur: "false", libelle: t("liste.non") },
              ],
            },
          ]}
          vide={ecrit ? t("donateur.vide_gestion") : t("donateur.vide")}
          actions={
            ecrit
              ? (d) => (
                  <Bouton variante="discret" aria-label={t("donateur.modifier", { nom: d.nom })} onClick={() => saisie.ouvrir({ donateur: d })}>
                    {t("commun.modifier")}
                  </Bouton>
                )
              : undefined
          }
        />
      </section>
    </>
  );
}
