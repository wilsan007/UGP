import { useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Pastille } from "../../shared/ui/Pastille";
import type { Entite } from "./donnees";
import { TYPES_ENTITE } from "./donnees";

/** L'administration centrale, les ministères et les agences : ils se désactivent, sans se supprimer. */
export function Entites() {
  const { t } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { zone, ...saisie } = useSaisie<{ entite: Entite | null }>();
  const entite = saisie.ouverte?.entite ?? null;
  const type = (valeur: string) => t(`entite.type_${valeur}`);
  const champs: ChampSaisie[] = [
    { nom: "code", etiquette: t("entite.code"), genre: "texte", obligatoire: true, maximum: 20 },
    { nom: "nom", etiquette: t("entite.nom"), genre: "texte", obligatoire: true, maximum: 200 },
    // Le type ne change pas après la création : des droits en dépendent.
    ...(entite
      ? [{ nom: "actif", etiquette: t("entite.actif_aide"), genre: "booleen" as const }]
      : [{ nom: "type", etiquette: t("entite.type"), genre: "choix" as const, obligatoire: true, choix: TYPES_ENTITE.map((v) => ({ valeur: v, libelle: type(v) })) }]),
  ];
  return (
    <>
      <div className="actions">
        <Bouton onClick={() => saisie.ouvrir({ entite: null })}>{t("entite.nouvelle")}</Bouton>
      </div>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {saisie.ouverte && (
          <Formulaire
            key={entite?.id ?? "nouvelle"}
            titre={entite ? t("entite.modifier", { nom: entite.nom }) : t("entite.nouvelle")}
            chemin={entite ? `/entites/${entite.id}` : "/entites"}
            methode={entite ? "PATCH" : "POST"}
            avecId={!entite}
            champs={champs}
            initiales={entite ? { code: entite.code, nom: entite.nom, actif: entite.actif } : {}}
            onEnregistre={(e) => saisie.reussir(t("commun.enregistre", { element: (e as Entite).nom }))}
            onFermer={saisie.fermer}
          />
        )}
      </div>
      <section className="card">
        <Grille<Entite>
          legende={t("admin.entites")}
          chemin="/entites"
          identifiant={(e) => e.id}
          recherche={recherche}
          onRecherche={useChangerRecherche()}
          chercher={t("entite.chercher")}
          vide={t("entite.vide")}
          colonnes={[
            { cle: "code", titre: t("entite.code"), tri: "croissant", cellule: (e) => e.code },
            { cle: "nom", titre: t("entite.nom"), tri: "croissant", cellule: (e) => e.nom },
            { cle: "type", titre: t("entite.type"), tri: "croissant", cellule: (e) => type(e.type) },
            { cle: "actif", titre: t("don.etat"), cellule: (e) => <Pastille>{t(e.actif ? "entite.active" : "entite.desactivee")}</Pastille> },
          ]}
          actions={(e) => (
            <Bouton variante="discret" aria-label={t("entite.modifier", { nom: e.nom })} onClick={() => saisie.ouvrir({ entite: e })}>
              {t("commun.modifier")}
            </Bouton>
          )}
        />
      </section>
    </>
  );
}
