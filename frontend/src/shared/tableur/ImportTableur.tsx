import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { appeler, ErreurApi } from "../api/client";
import { messageErreur } from "../api/erreurs";
import { telechargerFichier } from "../api/telecharger";
import { controler } from "../fichier/controle";
import type { Refus } from "../fichier/controle";
import { tailleLisible } from "../fichier/taille";
import "../formulaire/formulaire.css";
import { Bouton } from "../ui/Bouton";
import { Champ } from "../ui/Champ";
import { Message } from "../ui/Message";
import { RapportImport } from "./RapportImport";
import type { Rapport } from "./RapportImport";
import "./tableur.css";

export type GenreImport = "donateurs" | "dons" | "projets";

/**
 * L'import d'une liste depuis un tableur — le fond de compta (`ImportPage`, `importConfig`), la forme d'UGP.
 *
 * Deux temps, comme la reprise de TOMOTO : « Contrôler » lit le fichier et dit les refus **sans rien
 * écrire** ; « Importer » n'est proposé que si aucune ligne n'est refusée, et le serveur refait le même
 * contrôle. Une ligne refusée et rien n'est écrit.
 */
export function ImportTableur({ genre, onFermer }: { genre: GenreImport; onFermer: () => void }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  const enCours = useRef(false);
  const [fichier, definirFichier] = useState<File | null>(null);
  const [erreur, definirErreur] = useState<string | null>(null);
  const [refus, definirRefus] = useState<string | null>(null);
  const [rapport, definirRapport] = useState<Rapport | null>(null);
  const [envoi, definirEnvoi] = useState<"controle" | "import" | null>(null);
  const [fait, definirFait] = useState<string | null>(null);

  function messageRefus(motif: Refus) {
    if (motif === "vide") return t("import.fichier_vide");
    if (motif === "trop_gros") return t("import.fichier_gros");
    if (motif === "type") return t("import.fichier_type");
    return t("import.fichier_contenu");
  }

  async function choisir(f: File | null) {
    definirErreur(null);
    definirRefus(null);
    definirRapport(null);
    definirFait(null);
    definirFichier(null);
    if (!f) return;
    const motif = await controler(f, "tableur");
    if (motif) {
      definirErreur(messageRefus(motif));
      champ.current?.focus();
      return;
    }
    definirFichier(f);
  }

  async function telecharger() {
    definirRefus(null);
    try {
      await telechargerFichier(`/imports/${genre}/modele.xlsx`);
    } catch (echec) {
      definirRefus(messageErreur(echec, t));
    }
  }

  async function envoyer(mode: "controle" | "import") {
    if (enCours.current) return;
    definirRefus(null);
    definirFait(null);
    if (!fichier) {
      if (!erreur) definirErreur(t("depot.choisir"));
      champ.current?.focus();
      return;
    }
    enCours.current = true;
    definirEnvoi(mode);
    definirRapport(null);
    const corps = new FormData();
    corps.set("fichier", fichier);
    try {
      const recu = await appeler<Rapport>(`/imports/${genre}${mode === "controle" ? "?controler=1" : ""}`, {
        methode: "POST",
        corps,
      });
      definirRapport(recu);
      if (mode === "import") definirFait(t("import.fait", { nombre: recu.acceptees }));
    } catch (echec) {
      if (echec instanceof ErreurApi && echec.code === "IMPORT_REFUSE" && echec.corps) {
        definirRapport(echec.corps as Rapport); // le rapport voyage avec le refus
        definirRefus(t("import.refuse"));
      } else if (echec instanceof ErreurApi && echec.champ === "fichier") {
        definirErreur(messageErreur(echec, t));
        champ.current?.focus();
      } else definirRefus(messageErreur(echec, t));
    } finally {
      enCours.current = false;
      definirEnvoi(null);
    }
  }

  function soumettre(e: FormEvent) {
    e.preventDefault();
    void envoyer("controle");
  }

  const etiquette = (colonne: string | null) =>
    colonne ? t(`import.colonne_${colonne}`, { defaultValue: colonne }) : t("import.fichier_entier");

  return (
    <form
      className="formulaire"
      aria-labelledby={`${id}-titre`}
      onSubmit={soumettre}
      noValidate
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onFermer();
      }}
    >
      <h2 id={`${id}-titre`} className="titre-section">
        {t(`import.titre_${genre}`)}
      </h2>
      <p>
        <Bouton variante="secondaire" onClick={() => void telecharger()}>
          {t("import.modele")}
        </Bouton>
      </p>
      <div className="formulaire__champs">
        <Champ
          ref={champ}
          type="file"
          accept=".xlsx,.csv"
          etiquette={t("import.fichier")}
          aide={
            fichier
              ? t("depot.choisi", { nom: fichier.name, taille: tailleLisible(fichier.size, i18n.language, t) })
              : t("import.aide")
          }
          aria-required
          onChange={(e) => void choisir(e.target.files?.[0] ?? null)}
          {...(erreur ? { erreur } : {})}
        />
      </div>
      {refus && <Message variante="danger">{refus}</Message>}
      {fait && <Message variante="succes">{fait}</Message>}
      {rapport && !fait && <RapportImport rapport={rapport} etiquette={etiquette} />}
      <div className="formulaire__actions">
        <Bouton type="submit" chargement={envoi === "controle"} disabled={envoi !== null}>
          {t("import.controler")}
        </Bouton>
        {rapport && !fait && rapport.refus.length === 0 && rapport.acceptees > 0 && (
          <Bouton chargement={envoi === "import"} disabled={envoi !== null} onClick={() => void envoyer("import")}>
            {t("import.importer", { nombre: rapport.acceptees })}
          </Bouton>
        )}
        <Bouton variante="secondaire" onClick={onFermer}>
          {t("commun.fermer")}
        </Bouton>
      </div>
    </form>
  );
}
