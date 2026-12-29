import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherInstant } from "../../shared/dates";
import { Formulaire } from "../../shared/formulaire/Formulaire";
import type { ChampSaisie } from "../../shared/formulaire/Formulaire";
import { useSaisie } from "../../shared/formulaire/useSaisie";
import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Pastille } from "../../shared/ui/Pastille";
import { Confirmation } from "../../shared/gabarits/Confirmation";
import { optionReference } from "../projets/SaisieProjet";
import type { Utilisateur } from "./donnees";
import { ROLES } from "./donnees";

type Saisie = { compte: Utilisateur | null } | { reinitialiser: Utilisateur };

/** Les comptes. Un mot de passe provisoire ne s'affiche qu'une fois : il n'est gardé nulle part. */
export function Comptes() {
  const { t, i18n } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const { zone, ...saisie } = useSaisie<Saisie>();
  const [secret, definirSecret] = useState<{ courriel: string; mot: string } | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);
  const ouverte = saisie.ouverte;
  const compte = ouverte && "compte" in ouverte ? ouverte.compte : null;

  function ouvrir(quoi: Saisie) {
    definirSecret(null);
    definirRefus(null);
    saisie.ouvrir(quoi);
  }
  async function reinitialiser(u: Utilisateur) {
    try {
      const reponse = await appeler<{ mot_de_passe_provisoire: string }>(`/utilisateurs/${u.id}/reinitialisation`, { methode: "POST", corps: {} });
      definirSecret({ courriel: u.courriel, mot: reponse.mot_de_passe_provisoire });
      saisie.reussir(t("compte.reinitialise", { nom: u.nom_complet }));
    } catch (erreur) {
      saisie.fermer();
      definirRefus(messageErreur(erreur, t));
    }
  }

  async function debloquer(u: Utilisateur) {
    definirSecret(null);
    definirRefus(null);
    try {
      await appeler(`/utilisateurs/${u.id}/deblocage`, { methode: "POST", corps: {} });
      saisie.reussir(t("compte.debloque", { nom: u.nom_complet }));
    } catch (erreur) {
      saisie.fermer();
      definirRefus(messageErreur(erreur, t));
    }
  }

  const champs: ChampSaisie[] = [
    ...(compte ? [] : [{ nom: "courriel", etiquette: t("compte.courriel"), genre: "texte" as const, obligatoire: true, maximum: 254 }]),
    { nom: "nom_complet", etiquette: t("compte.nom"), genre: "texte", obligatoire: true, maximum: 200 },
    { nom: "fonction", etiquette: t("compte.fonction"), genre: "texte", maximum: 200, videVaut: "" },
    { nom: "entite_id", etiquette: t("compte.entite"), genre: "combo", obligatoire: true, parcourir: true, source: { chemin: "/entites?actif=1", option: optionReference } },
    { nom: "role", etiquette: t("compte.role"), genre: "choix", obligatoire: true, choix: ROLES.map((r) => ({ valeur: r, libelle: t(`role.${r}`) })) },
    ...(compte ? [{ nom: "is_active", etiquette: t("compte.actif_aide"), genre: "booleen" as const }] : []),
  ];

  return (
    <>
      <div className="actions">
        <Bouton onClick={() => ouvrir({ compte: null })}>{t("compte.nouveau")}</Bouton>
      </div>
      <div ref={zone} tabIndex={-1} className="detail__zone">
        {saisie.fait && <Message variante="succes">{saisie.fait}</Message>}
        {refus && <Message variante="danger">{refus}</Message>}
        {secret && (
          <Message variante="attention" resultat>
            {t("compte.provisoire", { courriel: secret.courriel })} <code data-testid="provisoire">{secret.mot}</code>
          </Message>
        )}
        {ouverte && "compte" in ouverte && (
          <Formulaire
            key={compte?.id ?? "nouveau"}
            titre={compte ? t("compte.modifier", { nom: compte.nom_complet }) : t("compte.nouveau")}
            chemin={compte ? `/utilisateurs/${compte.id}` : "/utilisateurs"}
            methode={compte ? "PATCH" : "POST"}
            avecId={!compte}
            champs={champs}
            initiales={
              compte
                ? {
                    nom_complet: compte.nom_complet,
                    fonction: compte.fonction,
                    entite_id: { texte: compte.entite_nom, choix: { id: compte.entite_id, code: compte.entite_id, libelle: compte.entite_nom } },
                    role: compte.role,
                    is_active: compte.is_active,
                  }
                : {}
            }
            onEnregistre={(reponse) => {
              const u = reponse as Utilisateur & { mot_de_passe_provisoire?: string };
              if (u.mot_de_passe_provisoire) definirSecret({ courriel: u.courriel, mot: u.mot_de_passe_provisoire });
              saisie.reussir(t("commun.enregistre", { element: u.nom_complet }));
            }}
            onFermer={saisie.fermer}
          />
        )}
        {ouverte && "reinitialiser" in ouverte && (
          <Confirmation
            titre={t("compte.reinitialiser_question", { nom: ouverte.reinitialiser.nom_complet })}
            message={t("compte.reinitialiser_effet")}
            confirmer={t("compte.reinitialiser")}
            renoncer={t("don.renoncer")}
            onConfirmer={() => void reinitialiser(ouverte.reinitialiser)}
            onRenoncer={saisie.fermer}
          />
        )}
      </div>
      <section className="card">
        <Grille<Utilisateur>
          legende={t("admin.comptes")}
          chemin="/utilisateurs"
          identifiant={(u) => u.id}
          recherche={recherche}
          onRecherche={useChangerRecherche()}
          chercher={t("compte.chercher")}
          vide={t("compte.vide")}
          colonnes={[
            { cle: "nom", titre: t("compte.nom"), tri: "croissant", cellule: (u) => u.nom_complet },
            { cle: "courriel", titre: t("compte.courriel"), tri: "croissant", cellule: (u) => u.courriel },
            { cle: "entite", titre: t("compte.entite"), cellule: (u) => u.entite_nom },
            { cle: "role", titre: t("compte.role"), tri: "croissant", cellule: (u) => t(`role.${u.role}`) },
            { cle: "connexion", titre: t("compte.derniere_connexion"), cellule: (u) => (u.last_login ? afficherInstant(u.last_login, i18n.language) : t("compte.jamais")) },
            { cle: "actif", titre: t("don.etat"), cellule: (u) => <Pastille>{t(u.is_active ? "compte.actif" : "compte.desactive")}</Pastille> },
          ]}
          actions={(u) => (
            <>
              <Bouton variante="discret" aria-label={t("compte.modifier", { nom: u.nom_complet })} onClick={() => ouvrir({ compte: u })}>
                {t("commun.modifier")}
              </Bouton>
              <Bouton variante="discret" aria-label={t("compte.reinitialiser_de", { nom: u.nom_complet })} onClick={() => ouvrir({ reinitialiser: u })}>
                {t("compte.reinitialiser")}
              </Bouton>
              <Bouton variante="discret" aria-label={t("compte.debloquer_de", { nom: u.nom_complet })} onClick={() => void debloquer(u)}>
                {t("compte.debloquer")}
              </Bouton>
            </>
          )}
        />
      </section>
    </>
  );
}
