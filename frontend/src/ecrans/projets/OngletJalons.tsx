import { useTranslation } from "react-i18next";

import { afficherDate, aujourdhui } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Tableau } from "../../shared/liste/Tableau";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import type { Jalon, Projet } from "./donnees";
import { cheminJalons, ETAPES, etatJalon, ferme, useDroitsProjets } from "./donnees";
import { EtatDuJalon } from "./Etats";

type Saisie = { genre: "nouveau" } | { genre: "fait" | "modifier"; jalon: Jalon };

/** Les jalons : saisis et mis à jour par ceux qui mènent le projet. */
export function OngletJalons({ projet }: { projet: Projet }) {
  const { t, i18n } = useTranslation();
  const { saisit } = useDroitsProjets();
  const { zone, ...saisie } = useSaisie<Saisie>();
  const ouvrable = saisit(projet) && !ferme(projet);
  const ouverte = saisie.ouverte;
  const jour = aujourdhui();
  const date = (iso: string) => afficherDate(iso, i18n.language);
  const champs: ChampSaisie[] = [
    { nom: "intitule", etiquette: t("jalon.intitule"), genre: "texte", obligatoire: true, maximum: 300 },
    {
      nom: "etape",
      etiquette: t("projet.etape"),
      genre: "choix",
      obligatoire: true,
      choix: ETAPES.map((valeur) => ({ valeur, libelle: t(`projet.etape_${valeur}`) })),
    },
    { nom: "date_prevue", etiquette: t("jalon.date_prevue"), genre: "date", obligatoire: true },
  ];
  return (
    <div ref={zone} tabIndex={-1} className="detail__zone">
      {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
      {ouvrable && (
        <div className="actions">
          <Bouton variante="secondaire" onClick={() => saisie.ouvrir({ genre: "nouveau" })}>
            {t("jalon.nouveau")}
          </Bouton>
        </div>
      )}
      {ouverte?.genre === "nouveau" && (
        <Formulaire
          key="nouveau"
          titre={t("jalon.nouveau")}
          chemin={cheminJalons(projet)}
          avecId
          champs={champs}
          initiales={{ etape: projet.etape }}
          onEnregistre={() => saisie.reussir(t("jalon.ajoute"))}
          onFermer={saisie.fermer}
        />
      )}
      {ouverte?.genre === "fait" && (
        <Formulaire
          key={`fait-${ouverte.jalon.id}`}
          titre={t("jalon.faire_titre", { intitule: ouverte.jalon.intitule })}
          chemin={`/jalons/${ouverte.jalon.id}`}
          methode="PATCH"
          champs={[{ nom: "date_reelle", etiquette: t("jalon.date_reelle"), genre: "date", obligatoire: true }]}
          initiales={{ date_reelle: jour }}
          onEnregistre={() => saisie.reussir(t("jalon.marque"))}
          onFermer={saisie.fermer}
        />
      )}
      {ouverte?.genre === "modifier" && (
        <Formulaire
          key={`modifier-${ouverte.jalon.id}`}
          titre={t("jalon.modifier_titre", { intitule: ouverte.jalon.intitule })}
          chemin={`/jalons/${ouverte.jalon.id}`}
          methode="PATCH"
          champs={[...champs, { nom: "date_reelle", etiquette: t("jalon.date_reelle"), genre: "date", aide: t("jalon.date_reelle_aide") }]}
          initiales={{
            intitule: ouverte.jalon.intitule,
            etape: ouverte.jalon.etape,
            date_prevue: ouverte.jalon.date_prevue,
            date_reelle: ouverte.jalon.date_reelle ?? "",
          }}
          onEnregistre={() => saisie.reussir(t("jalon.modifie"))}
          onFermer={saisie.fermer}
        />
      )}
      <Tableau<Jalon>
        legende={t("projet.onglet_jalons")}
        chemin={cheminJalons(projet)}
        vide={ouvrable ? t("jalon.vide_saisie") : t("jalon.vide")}
        colonnes={[
          { cle: "intitule", titre: t("jalon.intitule"), cellule: (j) => j.intitule },
          { cle: "etape", titre: t("projet.etape"), cellule: (j) => t(`projet.etape_${j.etape}`) },
          { cle: "date_prevue", titre: t("jalon.date_prevue"), cellule: (j) => date(j.date_prevue) },
          { cle: "date_reelle", titre: t("jalon.date_reelle"), cellule: (j) => (j.date_reelle ? date(j.date_reelle) : t("jalon.pas_fait")) },
          { cle: "etat", titre: t("projet.etat"), cellule: (j) => <EtatDuJalon etat={etatJalon(j, jour)} /> },
        ]}
        actions={
          ouvrable
            ? (jalon) => (
                <>
                  {!jalon.date_reelle && (
                    <Bouton
                      variante="discret"
                      aria-label={t("jalon.faire_titre", { intitule: jalon.intitule })}
                      onClick={() => saisie.ouvrir({ genre: "fait", jalon })}
                    >
                      {t("jalon.faire")}
                    </Bouton>
                  )}
                  <Bouton
                    variante="discret"
                    aria-label={t("jalon.modifier_titre", { intitule: jalon.intitule })}
                    onClick={() => saisie.ouvrir({ genre: "modifier", jalon })}
                  >
                    {t("commun.modifier")}
                  </Bouton>
                </>
              )
            : undefined
        }
      />
    </div>
  );
}
