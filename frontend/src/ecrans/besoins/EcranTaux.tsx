import { Link, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { afficherDate } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { decimalesExactes, epurer, formater } from "../../shared/money/montant";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { PageEntete } from "../../shared/ui/PageEntete";
import { useDevises } from "../dons/donnees";
import type { Taux } from "./donnees";
import { useEcritReferentiel } from "./donnees";
import "../../shared/gabarits/detail.css";

/** Les taux de change : on en ajoute, on ne les retouche pas (un taux faux se corrige par un plus récent). */
export function EcranTaux() {
  const { t, i18n } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const ecrit = useEcritReferentiel();
  const { devises, reference } = useDevises();
  const { zone, ...saisie } = useSaisie<true>();
  const valeur = (taux: string) => formater(epurer(taux), i18n.language, decimalesExactes(epurer(taux), 0));
  return (
    <>
      <Link to="/besoins" activeOptions={{ exact: true }} className="detail__retour">
        {t("besoin.retour")}
      </Link>
      <PageEntete titre={t("taux.titre")} intro={t("taux.intro", { reference })}>
        {ecrit && <Bouton onClick={() => saisie.ouvrir(true)}>{t("taux.nouveau")}</Bouton>}
      </PageEntete>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {saisie.ouverte && (
          <Formulaire
            titre={t("taux.nouveau")}
            chemin="/taux"
            avecId
            champs={[
              {
                nom: "devise",
                etiquette: t("taux.devise"),
                genre: "choix",
                obligatoire: true,
                choix: devises.filter((d) => d.code !== reference).map((d) => ({ valeur: d.code, libelle: `${d.code} — ${d.nom}` })),
              },
              { nom: "date_taux", etiquette: t("taux.date"), genre: "date", obligatoire: true },
              { nom: "taux", etiquette: t("taux.valeur", { reference }), genre: "montant", obligatoire: true },
              { nom: "source", etiquette: t("taux.source"), genre: "texte", obligatoire: true, maximum: 200 },
            ]}
            onEnregistre={(x) => saisie.reussir(t("commun.enregistre", { element: (x as Taux).devise }))}
            onFermer={saisie.fermer}
          />
        )}
      </div>
      <section className="card">
        <Grille<Taux>
          legende={t("taux.titre")}
          chemin="/taux"
          identifiant={(x) => x.id}
          recherche={recherche}
          onRecherche={useChangerRecherche()}
          chercher={t("taux.chercher")}
          vide={t("taux.vide")}
          colonnes={[
            { cle: "devise", titre: t("taux.devise"), tri: "croissant", cellule: (x) => x.devise },
            { cle: "date", titre: t("taux.date"), cellule: (x) => afficherDate(x.date_taux, i18n.language) },
            { cle: "taux", titre: t("taux.valeur", { reference }), montant: true, cellule: (x) => valeur(x.taux) },
            { cle: "source", titre: t("taux.source"), cellule: (x) => x.source },
          ]}
        />
      </section>
    </>
  );
}
