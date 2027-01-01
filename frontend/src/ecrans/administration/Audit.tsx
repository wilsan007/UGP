import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { appeler } from "../../shared/api/client";
import { messageErreur } from "../../shared/api/erreurs";
import { afficherInstant } from "../../shared/dates";
import { Grille } from "../../shared/liste/Grille";
import type { RechercheListe } from "../../shared/liste/recherche";
import { useChangerRecherche } from "../../shared/liste/useRechercheListe";
import { Bouton } from "../../shared/ui/Bouton";
import { Message } from "../../shared/ui/Message";
import { Selecteur } from "../../shared/ui/Selecteur";
import type { LigneAudit } from "./donnees";

/** Les tables que la base journalise. */
const TABLES = [
  "utilisateur", "entite", "circuit_etape", "don", "don_avenant", "versement", "don_obligation", "donateur", "projet", "projet_don", "jalon",
  "ptba", "ptba_activite", "rapport", "rapport_activite", "decaissement", "decaissement_etape", "signature", "derogation", "document",
  "domaine", "besoin", "taux_change", "dossier", "dossier_evenement", "composante", "indicateur", "mesure", "tache", "tache_evenement", "tache_action",
  "avis_bailleur", "projet_membre", "compte_projet", "ptba_avis", "seuil_passation", "consultation", "offre",
  "action_financement", "dossier_action",
  "document_portefeuille", "portefeuille_convention", "portefeuille_flux", "portefeuille_complement",
  "document_convention", "document_bailleur", "document_partenariat", "document_ptba", "document_tdr", "document_dao",
  "document_decaissement", "document_projet",
];

type Integrite = { intacte: boolean; premiere_ligne_alteree: number | null };

/** Qui a fait quoi, et quand. La chaîne d'empreintes se vérifie à la demande. */
export function Audit() {
  const { t, i18n } = useTranslation();
  const recherche = useSearch({ strict: false }) as RechercheListe;
  const changer = useChangerRecherche();
  const [table, definirTable] = useState("");
  const [integrite, definirIntegrite] = useState<Integrite | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);
  const [envoi, definirEnvoi] = useState(false);
  const nomTable = (code: string) => t(`table.${code}`, { defaultValue: code });

  async function verifier() {
    definirEnvoi(true);
    definirRefus(null);
    definirIntegrite(null);
    try {
      definirIntegrite(await appeler<Integrite>("/audit/integrite"));
    } catch (erreur) {
      definirRefus(messageErreur(erreur, t));
    } finally {
      definirEnvoi(false);
    }
  }
  const valeur = (brute: unknown, nom: string | null) =>
    nom ?? (brute === null || brute === "" ? t("audit.vide_valeur") : typeof brute === "object" ? JSON.stringify(brute) : String(brute));

  return (
    <>
      <div className="actions">
        <Selecteur
          etiquette={t("audit.table")}
          valeur={table}
          options={[{ valeur: "", libelle: t("audit.toutes") }, ...TABLES.map((code) => ({ valeur: code, libelle: nomTable(code) }))]}
          onChange={(code) => {
            definirTable(code);
            changer((r) => ({ ...r, page: undefined }));
          }}
        />
        <Bouton variante="secondaire" aria-busy={envoi || undefined} onClick={() => void verifier()}>
          {t("audit.verifier")}
        </Bouton>
      </div>
      {refus && <Message variante="danger">{refus}</Message>}
      {integrite && (
        <Message variante={integrite.intacte ? "succes" : "danger"}>
          {integrite.intacte ? t("audit.intacte") : t("audit.alteree", { ligne: integrite.premiere_ligne_alteree })}
        </Message>
      )}
      <section className="card">
        <Grille<LigneAudit>
          legende={t("admin.audit")}
          chemin={table ? `/audit?table=${table}` : "/audit"}
          identifiant={(l) => String(l.id)}
          recherche={recherche}
          onRecherche={changer}
          vide={t("audit.vide")}
          colonnes={[
            { cle: "quand", titre: t("audit.quand"), cellule: (l) => afficherInstant(l.survenu_le, i18n.language) },
            { cle: "qui", titre: t("audit.qui"), cellule: (l) => l.acteur ?? t("audit.systeme") },
            { cle: "action", titre: t("audit.action"), cellule: (l) => t(`audit.action_${l.action}`) },
            { cle: "objet", titre: t("audit.objet"), cellule: (l) => [nomTable(l.table_nom), l.objet].filter(Boolean).join(" · ") },
            {
              cle: "changements",
              titre: t("audit.changements"),
              cellule: (l) => (
                <details>
                  <summary>{t("audit.champs", { count: l.changements.length })}</summary>
                  <ul>
                    {l.changements.map((c) => (
                      <li key={c.champ}>
                        <strong>{c.champ.replaceAll("_", " ")}</strong> : {l.action !== "INSERT" && valeur(c.avant, c.avant_nom)}
                        {l.action === "UPDATE" && " → "}
                        {l.action !== "DELETE" && valeur(c.apres, c.apres_nom)}
                      </li>
                    ))}
                  </ul>
                </details>
              ),
            },
          ]}
        />
      </section>
    </>
  );
}
